import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { BrowserEventDispatcher } from '@wlindabla/event_dispatcher/browser';
import { HttpClientEvents } from '@wlindabla/http_client/events';
import { AuthSubscriber, AuthRefreshSubscriber } from '@wlindabla/http_client';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils, sendRequest } from '../src/utils';
import { UploadState } from '../src/types';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Seen = { path: string; headers: Headers; body: unknown };

function mockFetch(answer: (seen: Seen, init: RequestInit) => Response | Promise<Response> | undefined = () => undefined) {
    const seen: Seen[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const call = { path: String(url).split('/').pop()!, headers: new Headers(init.headers), body: init.body };
        seen.push(call);
        return (await answer(call, init)) ?? json(call.path === 'init' ? { mediaId: '42' } : { ok: true });
    }));
    return seen;
}

const hang = (init: RequestInit) => new Promise<Response>((_, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (init.signal?.aborted) return abort();
    init.signal?.addEventListener('abort', abort);
});

function createUploader(options = {}, dispatcher: any = new NodeEventDispatcher(), http?: any) {
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher, http));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher, http));
    const cache = { getItem: vi.fn(), setItem: vi.fn() };
    const uploader = new ChunkedFileUploader(dispatcher, cache, { chunkSize: 4, concurrency: 2, ...options }, http)
        .withFile(new File(['0123456789'], 'a.txt'))
        .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
    return { uploader, dispatcher };
}

const spyRequests = (dispatcher: any) => {
    const urls: string[] = [];
    dispatcher.addListener(HttpClientEvents.REQUEST, (e: any) => { urls.push(String(e.getUrl()).split('/').pop()!); });
    return urls;
};

beforeEach(() => {
    vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('hash');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe.each([
    ['node', () => new NodeEventDispatcher()],
    ['browser', () => new BrowserEventDispatcher(new EventTarget() as any)],
])('FetchRequest with the %s dispatcher', (_name, make) => {
    it('sends init, chunks and finalize through the http events', async () => {
        const seen = mockFetch();
        const { uploader, dispatcher } = createUploader({}, make());
        const urls = spyRequests(dispatcher);
        await uploader.upload();
        expect(urls).toEqual(['init', 'upload', 'upload', 'upload', 'finalize']);
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        const chunk = seen[1]!;
        expect(chunk.body).toBeInstanceOf(FormData);
        expect(chunk.headers.get('content-type')).toBeNull();
    });
});

describe('FetchRequest integration', () => {
    it('keeps http subscribers isolated on a separate dispatcher', async () => {
        mockFetch();
        const http = new NodeEventDispatcher();
        const { uploader, dispatcher } = createUploader({}, new NodeEventDispatcher(), http);
        const onUploadDispatcher = spyRequests(dispatcher);
        const onHttpDispatcher = spyRequests(http);
        await uploader.upload();
        expect(onUploadDispatcher).toEqual([]);
        expect(onHttpDispatcher).toHaveLength(5);
    });

    it('binds the caller signal to request.cancel()', async () => {
        mockFetch((_c, init) => hang(init));
        const controller = new AbortController();
        const done = sendRequest(new NodeEventDispatcher(), { url: 'https://api.test/x', signal: controller.signal });
        setTimeout(() => controller.abort(), 10);
        await expect(done).rejects.toThrow('cancelled');
    });

    it('does not reach the network with an already aborted signal', async () => {
        const seen = mockFetch();
        const controller = new AbortController();
        controller.abort();
        await expect(sendRequest(new NodeEventDispatcher(), { url: 'https://api.test/x', signal: controller.signal })).rejects.toThrow('cancelled');
        expect(seen).toHaveLength(0);
    });

    it.each([
        ['AuthSubscriber only', false],
        ['a token given in upload headers', true],
    ])('refreshes an expired token on a chunk, with %s', async (_label, tokenInHeaders) => {
        let token = 'old';
        const seen = mockFetch((c) => c.path === 'upload' && c.headers.get('authorization') !== 'Bearer new' ? json({}, 401) : undefined);
        const http = new NodeEventDispatcher();
        const refresh = vi.fn(async () => (token = 'new'));
        http.addSubscriber(new AuthSubscriber({ token: () => token }));
        http.addSubscriber(new AuthRefreshSubscriber({}, http, refresh));
        const options = tokenInHeaders ? { headers: new Headers({ Authorization: 'Bearer old' }) } : {};
        const { uploader } = createUploader({ concurrency: 1, ...options }, new NodeEventDispatcher(), http);
        await uploader.upload();
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(refresh).toHaveBeenCalled();
        const uploads = seen.filter((c) => c.path === 'upload');
        console.log(_label, 'refresh calls:', refresh.mock.calls.length, 'chunk calls:', uploads.length);
        expect(uploads.at(-1)!.headers.get('authorization')).toBe('Bearer new');
    });
});
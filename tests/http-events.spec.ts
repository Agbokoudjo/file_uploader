import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { EventSubscriberInterface } from '@wlindabla/event_dispatcher';
import { HttpClientEvents, FetchBeforeSendEvent, TerminateEvent } from '@wlindabla/http_client/events';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { ResumeData, UploadState } from '../src/types';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const endpoints = { init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' };

function mockFetch() {
    const calls: { key: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const key = String(url).split('/').pop()!;
        calls.push({ key, headers: { ...(init.headers as Record<string, string>) } });
        return json(key === 'init' ? { mediaId: '42' } : { ok: true });
    }));
    return calls;
}
const cache = { getItem: async () => null as unknown as ResumeData, setItem: async () => {} };
const file = () => new File(['0123456789'], 'a.txt');

beforeEach(() => { vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('hash'); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('http_client events on the upload requests', () => {
    it('one dispatcher for the whole app: a listener sees init, every chunk and finalize', async () => {
        const calls = mockFetch();
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        const urls: string[] = [];
        dispatcher.addListener(HttpClientEvents.BEFORE_SEND, (e: FetchBeforeSendEvent) => {
            urls.push(String(e.getUrl()));
            e.mergeFetchOptions({ headers: { 'X-App-Version': '1.2.3' } });
        });
        await new ChunkedFileUploader(dispatcher, cache, { chunkSize: 5, concurrency: 1 }).withFile(file()).withEndpoints(endpoints).upload();
        expect(urls).toEqual(['https://api.test/init', 'https://api.test/upload', 'https://api.test/upload', 'https://api.test/finalize']);
        expect(calls.map((c) => c.headers['X-App-Version'] ?? c.headers['x-app-version'])).toEqual(['1.2.3', '1.2.3', '1.2.3', '1.2.3']);
    });

    it('a custom subscriber can be written for the HTTP requests', async () => {
        mockFetch();
        const durations: number[] = [];
        class TimingSubscriber implements EventSubscriberInterface {
            getSubscribedEvents() { return { [HttpClientEvents.TERMINATE]: 'onTerminate' }; }
            onTerminate(_event: TerminateEvent) { durations.push(1); }
        }
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new TimingSubscriber());
        await new ChunkedFileUploader(dispatcher, cache, { chunkSize: 5, concurrency: 1 }).withFile(file()).withEndpoints(endpoints).upload();
        expect(durations).toHaveLength(4);
    });

    it('a separate httpDispatcher keeps the HTTP listeners away from the upload dispatcher', async () => {
        mockFetch();
        const uploadDispatcher = new NodeEventDispatcher();
        const httpDispatcher = new NodeEventDispatcher();
        const onUpload = vi.fn(), onHttp = vi.fn();
        uploadDispatcher.addListener(HttpClientEvents.BEFORE_SEND, onUpload);
        httpDispatcher.addListener(HttpClientEvents.BEFORE_SEND, onHttp);
        uploadDispatcher.addSubscriber(new InitializeUploadSubscriber(uploadDispatcher, httpDispatcher));
        uploadDispatcher.addSubscriber(new FinalizeUploadSubscriber(uploadDispatcher, httpDispatcher));
        const uploader = new ChunkedFileUploader(uploadDispatcher, cache, { chunkSize: 5, concurrency: 1 }, httpDispatcher)
            .withFile(file()).withEndpoints(endpoints);
        await uploader.upload();
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(onUpload).not.toHaveBeenCalled();
        expect(onHttp).toHaveBeenCalledTimes(4);
    });
});

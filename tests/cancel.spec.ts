import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { HttpFileUploaderEvents } from '../src/events';
import { UploadState } from '../src/types';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function mockFetch(upload: (n: number, init: RequestInit) => Response | Promise<Response> = () => json({ ok: true })) {
    const calls = { init: 0, upload: 0, finalize: 0 };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const key = String(url).split('/').pop() as keyof typeof calls;
        calls[key]++;
        if (key === 'upload') return upload(calls.upload, init);
        return json(key === 'init' ? { mediaId: '42' } : { ok: true });
    }));
    return calls;
}

const hang = (init: RequestInit) => new Promise<Response>((_, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (init.signal?.aborted) return abort();
    init.signal?.addEventListener('abort', abort);
});

function createUploader(options = {}) {
    const dispatcher = new NodeEventDispatcher();
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
    const events: string[] = [];
    for (const n of [HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_FAILED, HttpFileUploaderEvents.DOWNLOAD_MEDIA_FAILURE, HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_MAXRETRY_EXPIRE])
        dispatcher.addListener(n, () => { events.push(n); });
    const uploader = new ChunkedFileUploader(dispatcher, { getItem: vi.fn(), setItem: vi.fn() }, { chunkSize: 4, concurrency: 2, ...options })
        .withFile(new File(['0123456789'], 'a.txt'))
        .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
    return { uploader, events };
}

beforeEach(() => {
    vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('hash');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('cancel()', () => {
    it('aborts in flight chunks without retry, failure event nor finalize', async () => {
        const calls = mockFetch((_n, init) => hang(init));
        const { uploader, events } = createUploader();
        const done = uploader.upload();
        await vi.waitFor(() => expect(calls.upload).toBe(2));
        uploader.cancel();
        await done;
        expect(calls).toEqual({ init: 1, upload: 2, finalize: 0 });
        expect(events).toEqual([]);
        expect(uploader.getState()).toBe(UploadState.CANCELLED);
    });

    it('leaves a paused upload when cancelled', async () => {
        const calls = mockFetch();
        const { uploader } = createUploader({ concurrency: 1 });
        uploader.pause();
        const done = uploader.upload();
        await vi.waitFor(() => expect(calls.init).toBe(0), { timeout: 50 }).catch(() => {});
        uploader.cancel();
        await done;
        expect(calls.finalize).toBe(0);
    });

    it('can upload again after a cancel', async () => {
        const calls = mockFetch((n, init) => n <= 2 ? hang(init) : json({ ok: true }));
        const { uploader } = createUploader();
        const done = uploader.upload();
        await vi.waitFor(() => expect(calls.upload).toBe(2));
        uploader.cancel();
        await done;
        await uploader.upload();
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(calls.finalize).toBe(1);
    });

    it('still reports a real chunk failure', async () => {
        mockFetch(() => json({}, 500));
        const { uploader, events } = createUploader({ maxRetries: 1, chunkSize: 100 });
        await expect(uploader.upload()).rejects.toThrow('after 1 attempts');
        expect(events).toContain(HttpFileUploaderEvents.DOWNLOAD_MEDIA_FAILURE);
    });
});

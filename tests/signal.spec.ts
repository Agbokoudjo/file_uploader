import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { UploadState, ResumeData } from '../src/types';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const endpoints = { init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' };
const cache = { getItem: vi.fn(async () => null as unknown as ResumeData), setItem: vi.fn(async () => {}) };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function make(signal: AbortSignal, onUpload?: (n: number) => void) {
    const calls = { init: 0, upload: 0, finalize: 0 };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const key = String(url).split('/').pop() as keyof typeof calls;
        calls[key]++;
        if (key === 'upload') onUpload?.(calls.upload);
        return json(key === 'init' ? { mediaId: '42' } : { ok: true });
    }));
    const dispatcher = new NodeEventDispatcher();
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
    const uploader = new ChunkedFileUploader(dispatcher, cache, { chunkSize: 2, concurrency: 1, signal })
        .withFile(new File(['0123456789'], 'a.txt')).withEndpoints(endpoints);
    return { uploader, calls };
}

describe('options.signal', () => {
    it('an already aborted signal sends nothing and resolves as cancelled', async () => {
        const controller = new AbortController();
        controller.abort();
        const { uploader, calls } = make(controller.signal);
        await expect(uploader.upload()).resolves.toBeUndefined();
        expect(uploader.getState()).toBe(UploadState.CANCELLED);
        expect(calls).toEqual({ init: 0, upload: 0, finalize: 0 });
    });

    it('aborting during the upload stops it like cancel()', async () => {
        const controller = new AbortController();
        const { uploader, calls } = make(controller.signal, n => { if (n === 2) controller.abort(); });
        await expect(uploader.upload()).resolves.toBeUndefined();
        expect(uploader.getState()).toBe(UploadState.CANCELLED);
        expect(calls.upload).toBeLessThan(5);
        expect(calls.finalize).toBe(0);
    });

    it('a finished upload leaves no listener on the signal', async () => {
        const controller = new AbortController();
        const remove = vi.spyOn(controller.signal, 'removeEventListener');
        const { uploader } = make(controller.signal);
        await uploader.upload();
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
        controller.abort(); // must not change anything now
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
    });
});

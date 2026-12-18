import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { DefaultUploadResumeCacheAdapter } from '../src/cache';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { UploadState } from '../src/types';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

function build(cache: any, failChunk = -1) {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const k = String(url).split('/').pop();
        return k === 'upload' ? json({}, Number((init.body as FormData).get('chunkIndex')) === failChunk ? 500 : 200) : json(k === 'init' ? { mediaId: '42' } : { ok: true });
    }));
    const d = new NodeEventDispatcher();
    d.addSubscriber(new InitializeUploadSubscriber(d));
    d.addSubscriber(new FinalizeUploadSubscriber(d));
    return new ChunkedFileUploader(d, cache, { chunkSize: 5, concurrency: 1, maxRetries: 1, autoSave: true })
        .withFile(new File(['0123456789'], 'a.txt', { lastModified: 1000 }))
        .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
}

beforeEach(() => { vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('hash'); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('saved progress cleanup', () => {
    it('is removed after a successful upload (real adapter)', async () => {
        const cache = new DefaultUploadResumeCacheAdapter();
        const uploader = build(cache);
        await uploader.upload();
        expect(await cache.getItem('upload_a.txt')).toBeNull();
        expect(await uploader.loadResumeData('a.txt')).toBeNull();
    });

    it('is kept after a failed upload (chunk 0 was uploaded, chunk 1 failed)', async () => {
        const cache = new DefaultUploadResumeCacheAdapter();
        await expect(build(cache, 1).upload()).rejects.toThrow();
        expect(await cache.getItem('upload_a.txt')).not.toBeNull();
    });

    it('works with a cache that has no removeItem', async () => {
        const store = new Map<string, any>();
        const uploader = build({ getItem: async (k: string) => store.get(k) ?? null, setItem: async (k: string, v: any) => { store.set(k, v); } });
        await uploader.upload();
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(store.size).toBe(1);
    });

    it('a failing removeItem does not fail the upload', async () => {
        const uploader = build({ getItem: async () => null, setItem: async () => {}, removeItem: vi.fn().mockRejectedValue(new Error('denied')) });
        await uploader.upload();
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(console.warn).toHaveBeenCalled();
    });
});

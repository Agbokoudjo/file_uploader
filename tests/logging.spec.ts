import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { DefaultUploadResumeCacheAdapter } from '../src/cache';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

function createUploader(chunkStatus: number, cache: any = { getItem: vi.fn(), setItem: vi.fn() }) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const k = String(url).split('/').pop();
        return k === 'upload' ? json({}, chunkStatus) : json(k === 'init' ? { mediaId: '42' } : { ok: true });
    }));
    const d = new NodeEventDispatcher();
    d.addSubscriber(new InitializeUploadSubscriber(d));
    d.addSubscriber(new FinalizeUploadSubscriber(d));
    return new ChunkedFileUploader(d, cache, { chunkSize: 5, concurrency: 1, maxRetries: 2 })
        .withFile(new File(['0123456789'], 'a.txt'))
        .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
}

let spies: Record<'log' | 'info' | 'warn' | 'error', ReturnType<typeof vi.spyOn>>;
beforeEach(() => {
    vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('h');
    spies = { log: vi.spyOn(console, 'log'), info: vi.spyOn(console, 'info'), warn: vi.spyOn(console, 'warn'), error: vi.spyOn(console, 'error') };
    Object.values(spies).forEach((s) => s.mockImplementation(() => {}));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('console output', () => {
    it('stays silent during a successful upload', async () => {
        await createUploader(200).upload();
        Object.values(spies).forEach((s) => expect(s).not.toHaveBeenCalled());
    });

    it('stays silent when the upload fails: the event and the rejected promise are enough', async () => {
        await expect(createUploader(500).upload()).rejects.toThrow();
        Object.values(spies).forEach((s) => expect(s).not.toHaveBeenCalled());
    });

    it('stays silent when there is no saved data, with the real cache adapter', async () => {
        const cache = new DefaultUploadResumeCacheAdapter();
        spies.warn.mockClear(); // the adapter warns once about server-side use
        expect(await createUploader(200, cache).loadResumeData('a.txt')).toBeNull();
        expect(spies.warn).not.toHaveBeenCalled();
    });

    it('warns with the real error when the cache cannot be read', async () => {
        const failure = new Error('storage denied');
        const uploader = createUploader(200, { getItem: vi.fn().mockRejectedValue(failure), setItem: vi.fn() });
        expect(await uploader.loadResumeData('a.txt')).toBeNull();
        expect(spies.warn).toHaveBeenCalledWith('Could not read resume data for a.txt', failure);
    });
});

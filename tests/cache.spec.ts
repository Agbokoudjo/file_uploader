import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { DefaultUploadResumeCacheAdapter, UploadCacheError } from '../src/cache';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { ResumeData, UploadState } from '../src/types';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const data: ResumeData = { fileId: '42', fileName: 'a.txt', fileSize: 10, uploadedChunks: 1, lastChunkIndex: 0, lastBytePosition: 3, chunkSize: 3, concurrency: 1, uploadedChunkIndexes: [0], lastModified: 1000 };

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('hash'); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('DefaultUploadResumeCacheAdapter', () => {
    it('getItem resolves null when nothing is saved', async () => {
        expect(await new DefaultUploadResumeCacheAdapter().getItem('missing')).toBeNull();
    });

    it('getItem still rejects an invalid key', async () => {
        await expect(new DefaultUploadResumeCacheAdapter().getItem('')).rejects.toBeInstanceOf(UploadCacheError);
    });

    it('stores and returns data, with a copy', async () => {
        const cache = new DefaultUploadResumeCacheAdapter();
        await cache.setItem('k', data);
        expect(await cache.getItem('k')).toEqual(data);
    });

    it.each([
        ['uploadedChunkIndexes', { ...data, uploadedChunkIndexes: undefined }],
        ['uploadedChunkIndexes', { ...data, uploadedChunkIndexes: [0, -1] }],
        ['lastModified', { ...data, lastModified: undefined }],
    ])('setItem refuses data without a valid %s', async (_f, bad) => {
        await expect(new DefaultUploadResumeCacheAdapter().setItem('k', bad as unknown as ResumeData)).rejects.toBeInstanceOf(UploadCacheError);
    });

    it('a failed upload can be resumed through the real adapter', async () => {
        let failChunk = true;
        const sent: number[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
            const key = String(url).split('/').pop();
            if (key === 'upload') {
                const i = Number((init.body as FormData).get('chunkIndex'));
                if (failChunk && i === 1) return json({}, 500);
                sent.push(i);
            }
            return json(key === 'init' ? { mediaId: '42' } : { ok: true });
        }));
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        const cache = new DefaultUploadResumeCacheAdapter();
        const uploader = new ChunkedFileUploader(dispatcher, cache, { chunkSize: 3, concurrency: 1, maxRetries: 1, autoSave: true })
            .withFile(new File(['0123456789'], 'a.txt', { lastModified: 1000 }))
            .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
        await expect(uploader.upload()).rejects.toThrow();

        failChunk = false; sent.length = 0;
        const saved = await uploader.loadResumeData('a.txt');
        expect(saved).not.toBeNull();
        await uploader.resumeUpload(saved!);
        expect(sent.sort()).toEqual([1, 2, 3].filter((i) => !saved!.uploadedChunkIndexes.includes(i)));
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
    });
});

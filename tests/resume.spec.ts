import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { HttpFileUploaderEvents, UploadStateChangedEvent } from '../src/events';
import { ResumeData, UploadState } from '../src/types';
import { InvalidResumeDataException } from '../src/exceptions';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** `fail` lists the chunk indexes the server refuses. Returns the indexes actually sent. */
function mockFetch(fail: number[] = []) {
    const sent: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const key = String(url).split('/').pop();
        if (key === 'upload') {
            const index = Number((init.body as FormData).get('chunkIndex'));
            if (fail.includes(index)) { await new Promise((r) => setTimeout(r, 30)); return json({}, 500); }
            sent.push(index);
        }
        return json(key === 'init' ? { mediaId: '42' } : { ok: true });
    }));
    return sent;
}

function createUploader(options = {}) {
    const dispatcher = new NodeEventDispatcher();
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
    const store = new Map<string, ResumeData>();
    const cache = { getItem: vi.fn(async (k: string) => store.get(k) as ResumeData), setItem: vi.fn(async (k: string, d: ResumeData) => { store.set(k, d); }) };
    const states: UploadState[] = [];
    dispatcher.addListener(HttpFileUploaderEvents.UPLOAD_STATE_CHANGED, (e: UploadStateChangedEvent) => { states.push(e.newState); });
    // 10 bytes, chunks of 3: indexes 0, 1, 2 and a short chunk 3
    const uploader = new ChunkedFileUploader(dispatcher, cache, { chunkSize: 3, concurrency: 1, maxRetries: 1, autoSave: true, ...options })
        .withFile(new File(['0123456789'], 'a.txt', { lastModified: 1000 }))
        .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
    return { uploader, store, states };
}

beforeEach(() => {
    vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('hash');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('resumable upload', () => {
    it('saves every uploaded chunk, so a failed chunk is not forgotten', async () => {
        mockFetch([1]);
        const { uploader, store } = createUploader({ concurrency: 2 });
        await expect(uploader.upload()).rejects.toThrow();
        const saved = store.get('upload_a.txt')!;
        expect(saved.uploadedChunkIndexes).not.toContain(1);
        expect(saved.uploadedChunkIndexes).toEqual(expect.arrayContaining([0, 2, 3]));
        expect(saved.lastChunkIndex).toBe(3); // the old logic would resume at 4 and lose chunk 1
    });

    it('resumes only the missing chunks, then finalizes', async () => {
        mockFetch([1]);
        const { uploader, store } = createUploader({ concurrency: 2 });
        await expect(uploader.upload()).rejects.toThrow();

        const sent = mockFetch();
        const resumeData = (await uploader.loadResumeData('a.txt'))!;
        await uploader.resumeUpload(resumeData);
        expect(sent).toEqual([1]);
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(store.get('upload_a.txt')!.uploadedChunkIndexes).toHaveLength(4);
    });

    it('ignores data saved before 3.0.0 (no list of indexes): loadResumeData returns null, resumeUpload refuses', async () => {
        const sent = mockFetch();
        const { uploader, store } = createUploader();
        const legacy = { fileId: '42', fileName: 'a.txt', fileSize: 10, uploadedChunks: 2, lastChunkIndex: 1, lastBytePosition: 6, chunkSize: 3, concurrency: 1 } as unknown as ResumeData;
        store.set('upload_a.txt', legacy);
        expect(await uploader.loadResumeData('a.txt')).toBeNull();
        await expect(uploader.resumeUpload(legacy)).rejects.toBeInstanceOf(InvalidResumeDataException);
        expect(sent).toEqual([]);
    });

    it('refuses to resume with a different file (size or last modification date)', async () => {
        const sent = mockFetch();
        const { uploader, store } = createUploader();
        const data: ResumeData = { fileId: '42', fileName: 'a.txt', fileSize: 10, uploadedChunks: 1, lastChunkIndex: 0, lastBytePosition: 3, chunkSize: 3, concurrency: 1, uploadedChunkIndexes: [0], lastModified: 1000 };
        for (const other of [{ fileSize: 11 }, { lastModified: 2000 }, { fileName: 'b.txt' }, { chunkSize: 0 }]) {
            const bad = { ...data, ...other };
            store.set('upload_a.txt', bad);
            await expect(uploader.resumeUpload(bad)).rejects.toBeInstanceOf(InvalidResumeDataException);
        }
        expect(await uploader.loadResumeData('a.txt')).toBeNull();
        expect(sent).toEqual([]);
        store.set('upload_a.txt', data);
        expect(await uploader.loadResumeData('a.txt')).toEqual(data);
    });

    it('saved data carries lastModified', async () => {
        mockFetch([1]);
        const { uploader, store } = createUploader({ concurrency: 2 });
        await expect(uploader.upload()).rejects.toThrow();
        expect(store.get('upload_a.txt')!.lastModified).toBe(1000);
    });

    it('counts the real bytes of a short last chunk', async () => {
        const sent = mockFetch();
        const { uploader, store } = createUploader();
        const data: ResumeData = { fileId: '42', fileName: 'a.txt', fileSize: 10, uploadedChunks: 4, lastChunkIndex: 3, lastBytePosition: 10, chunkSize: 3, concurrency: 1, uploadedChunkIndexes: [0, 1, 2, 3], lastModified: 1000 };
        await uploader.resumeUpload(data);
        expect(sent).toEqual([]);
        expect(store.size).toBe(0);
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
    });

    it('enters FINALIZING before the finalize call', async () => {
        mockFetch();
        const { uploader, states } = createUploader();
        await uploader.upload();
        expect(states.slice(-2)).toEqual([UploadState.FINALIZING, UploadState.COMPLETED]);
    });
});

describe('failure handling', () => {
    it('starts no new chunk after a failure', async () => {
        const sent = mockFetch([0]);
        const { uploader } = createUploader({ concurrency: 1 });
        await expect(uploader.upload()).rejects.toThrow();
        expect(sent).toEqual([]);
    });
});

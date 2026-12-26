import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { UploadState, ResumeData } from '../src/types';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const base = { init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' };
const withStatus = { ...base, status: 'https://api.test/status' };
const cache = () => ({ getItem: vi.fn(async () => null as unknown as ResumeData), setItem: vi.fn(async () => {}) });

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function server(statusAnswer: () => Response) {
    const log = { sent: [] as number[], chunkSizes: [] as number[], statusUrls: [] as string[], statusHeaders: [] as unknown[], finalize: 0 };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const u = new URL(String(url));
        const key = u.pathname.slice(1);
        if (key === 'status') { log.statusUrls.push(u.toString()); log.statusHeaders.push(init.headers); return statusAnswer(); }
        if (key === 'upload') {
            const body = init.body as FormData;
            log.sent.push(Number(body.get('chunkIndex')));
            log.chunkSizes.push(Number(body.get('chunkSize')));
        }
        if (key === 'finalize') log.finalize++;
        return json(key === 'init' ? { mediaId: 'm-7' } : { ok: true });
    }));
    return log;
}

function uploader(options = {}, endpoints = withStatus) {
    const dispatcher = new NodeEventDispatcher();
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
    return new ChunkedFileUploader(dispatcher, cache(), { chunkSize: 5, concurrency: 1, ...options })
        .withFile(new File(['0123456789'], 'a.txt', { lastModified: 1 })).withEndpoints(endpoints);
}

describe('status endpoint', () => {
    it('upload() skips the chunks the server holds and uses the server chunk size, with an empty cache', async () => {
        const log = server(() => json({ uploadedChunkIndexes: [0, 1], chunkSize: 2 }));
        const u = uploader({ headers: { 'X-Test': 'yes' } });
        await u.upload();
        expect(u.getState()).toBe(UploadState.COMPLETED);
        expect(log.sent.sort()).toEqual([2, 3, 4]);
        expect(log.chunkSizes.sort()).toEqual([2, 2, 2]);
        expect(log.statusUrls).toEqual(['https://api.test/status?mediaId=m-7']);
        expect(new Headers(log.statusHeaders[0] as HeadersInit).get('X-Test')).toBe('yes');
        expect(log.finalize).toBe(1);
    });

    it('sends nothing but finalize when the server already holds everything', async () => {
        const log = server(() => json({ uploadedChunkIndexes: [0, 1, 2, 3, 4], chunkSize: 2 }));
        const u = uploader();
        await u.upload();
        expect(log.sent).toEqual([]);
        expect(log.finalize).toBe(1);
        expect(u.getState()).toBe(UploadState.COMPLETED);
    });

    it('a 404 means a new session: everything is sent', async () => {
        const log = server(() => json({ message: 'unknown' }, 404));
        await uploader().upload();
        expect(log.sent.sort()).toEqual([0, 1]);
    });

    it('an unusable answer falls back to a full upload with a warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        for (const answer of [() => json({ nope: 1 }), () => json({}, 500), () => new Response('<html>', { status: 200 })]) {
            const log = server(answer);
            const u = uploader();
            await u.upload();
            expect(u.getState()).toBe(UploadState.COMPLETED);
            expect(log.sent.sort()).toEqual([0, 1]);
        }
        expect(warn).toHaveBeenCalled();
    });

    it('no status endpoint configured: the request is never made', async () => {
        const log = server(() => json({ uploadedChunkIndexes: [0] , chunkSize: 5 }));
        await uploader({}, base as never).upload();
        expect(log.statusUrls).toEqual([]);
        expect(log.sent.sort()).toEqual([0, 1]);
    });

    it('without a chunkSize in the answer the held chunks cannot be trusted', async () => {
        const log = server(() => json({ uploadedChunkIndexes: [0] }));
        await uploader().upload();
        expect(log.sent.sort()).toEqual([0, 1]);
    });

    it('ignores indexes that do not exist for this file', async () => {
        const log = server(() => json({ uploadedChunkIndexes: [-1, 1.5, 99, 0], chunkSize: 2 }));
        const u = uploader();
        await u.upload();
        expect(log.sent.sort()).toEqual([1, 2, 3, 4]);
    });

    it('resumeUpload trusts the server over the local cache', async () => {
        const log = server(() => json({ uploadedChunkIndexes: [0], chunkSize: 2 }));
        const u = uploader();
        await u.resumeUpload({
            fileId: 'm-7', fileName: 'a.txt', fileSize: 10, lastModified: 1, chunkSize: 2, concurrency: 1,
            uploadedChunks: 4, lastChunkIndex: 3, lastBytePosition: 8, uploadedChunkIndexes: [0, 1, 2, 3]
        });
        expect(log.sent.sort()).toEqual([1, 2, 3, 4]);
        expect(u.getState()).toBe(UploadState.COMPLETED);
    });

    it('resumeUpload keeps the local data when the server cannot answer', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const log = server(() => json({}, 503));
        const u = uploader();
        await u.resumeUpload({
            fileId: 'm-7', fileName: 'a.txt', fileSize: 10, lastModified: 1, chunkSize: 2, concurrency: 1,
            uploadedChunks: 4, lastChunkIndex: 3, lastBytePosition: 8, uploadedChunkIndexes: [0, 1, 2, 3]
        });
        expect(log.sent).toEqual([4]);
    });
});

describe('status endpoint URL', () => {
    it('adds mediaId to an endpoint that already has a query string and encodes it', async () => {
        const log = server(() => json({ uploadedChunkIndexes: [], chunkSize: 5 }));
        await uploader({}, { ...base, status: 'https://api.test/status?tenant=a' } as never).upload();
        expect(log.statusUrls).toEqual(['https://api.test/status?tenant=a&mediaId=m-7']);
    });
});

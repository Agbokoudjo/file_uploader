import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { HttpFileUploaderEvents as E, UploadProgressEvent, InitializeUploadFailureEvent, FinalizeUploadFailureEvent } from '../src/events';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

function setup(answer: (key: string) => Response | Error = (k) => json(k === 'init' ? { mediaId: '42' } : { ok: true })) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const a = answer(String(url).split('/').pop()!);
        if (a instanceof Error) throw a;
        return a;
    }));
    const d = new NodeEventDispatcher();
    d.addSubscriber(new InitializeUploadSubscriber(d));
    d.addSubscriber(new FinalizeUploadSubscriber(d));
    const uploader = new ChunkedFileUploader(d, { getItem: vi.fn(), setItem: vi.fn() } as any, { chunkSize: 5, concurrency: 1, maxRetries: 1 })
        .withFile(new File(['0123456789'], 'a.txt'))
        .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
    return { d, uploader };
}

beforeEach(() => {
    vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('h');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('public events', () => {
    it('MEDIA_CHUNK_UPLOAD_SUCCESS delivers the progress, as the README says', async () => {
        const { d, uploader } = setup();
        const percentages: number[] = [];
        d.addListener(E.MEDIA_CHUNK_UPLOAD_SUCCESS, (e: UploadProgressEvent) => { percentages.push(e.percentage); });
        await uploader.upload();
        expect(percentages).toEqual([50, 100]);
    });

    it('UPLOAD_COMPLETE is dispatched when the upload completes', async () => {
        const { d, uploader } = setup();
        const seen: string[] = [];
        d.addListener(E.UPLOAD_COMPLETE, () => { seen.push('complete'); });
        await uploader.upload();
        expect(E.UPLOAD_COMPLETE).toBe('uploadComplete');
        expect(E.UPLOAD_FAILURE).toBe('uploadFailure');
        expect(seen).toEqual(['complete']);
    });

    it('no longer exposes the removed constants', () => {
        for (const name of ['DOWNLOAD_MEDIA_COMPLETE', 'DOWNLOAD_MEDIA_FAILURE', 'DOWNLOAD_MEDIA_RESUME', 'MEDIA_CHUNK_UPLOAD_STATUS', 'MEDIA_METADATA_SAVE_SUCCESS']) {
            expect((E as any)[name]).toBeUndefined();
        }
    });

    it.each([
        ['init', E.INITIALIZE_UPLOAD_FAILURE, () => json({}, 422), false, 422],
        ['init', E.INITIALIZE_UPLOAD_FAILURE, () => new TypeError('fetch failed'), true, undefined],
        ['finalize', E.FINALIZE_UPLOAD_FAILURE, () => json({ error: 'boom' }, 500), false, 500],
        ['finalize', E.FINALIZE_UPLOAD_FAILURE, () => new TypeError('fetch failed'), true, undefined],
    ])('%s failure event tells HTTP error from network error', async (phase, name, fail, isNetworkError, status) => {
        const { d, uploader } = setup((k) => k === phase ? (fail as any)() : json(k === 'init' ? { mediaId: '42' } : { ok: true }));
        const events: (InitializeUploadFailureEvent | FinalizeUploadFailureEvent)[] = [];
        d.addListener(name, (e: any) => { events.push(e); });
        await expect(uploader.upload()).rejects.toThrow();
        expect(events).toHaveLength(1);
        expect(events[0]!.isNetworkError).toBe(isNetworkError);
        expect(events[0]!.status).toBe(status);
        if (!isNetworkError) expect(events[0]!.responseData).toBeDefined();
    });
});

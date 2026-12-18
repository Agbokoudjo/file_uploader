import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { ChunkUploadFailedEvent } from '../src/events';
import { HttpFileUploaderEvents } from '../src/events';
import { ResumeData } from '../src/types';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('MEDIA_CHUNK_UPLOAD_FAILED', () => {
    it('dispatches a typed ChunkUploadFailedEvent with the former properties', async () => {
        vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('hash');
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (String(url).endsWith('/upload')) throw new TypeError('network down');
            return new Response(JSON.stringify({ mediaId: '42' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }));
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        const received: ChunkUploadFailedEvent[] = [];
        dispatcher.addListener(HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_FAILED, (e: ChunkUploadFailedEvent) => { received.push(e); });
        const cache = { getItem: vi.fn(async () => null as unknown as ResumeData), setItem: vi.fn(async () => {}) };
        const uploader = new ChunkedFileUploader(dispatcher, cache, { chunkSize: 5, concurrency: 1, maxRetries: 1 })
            .withFile(new File(['0123456789'], 'a.txt'))
            .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
        await expect(uploader.upload()).rejects.toThrow();
        expect(received).toHaveLength(1);
        const e = received[0];
        expect(e).toBeInstanceOf(ChunkUploadFailedEvent);
        expect(e.chunk.index).toBe(0);
        expect(e.chunkIndex).toBe(0);
        expect(e.attempt).toBe(1);
        expect(e.willRetry).toBe(false);
        expect(e.error).toBeInstanceOf(Error);
    });
});
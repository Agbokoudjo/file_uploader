import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { createChunkFormData, FileUtils } from '../src/utils';
import { ResumeData } from '../src/types';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('chunkOtherData', () => {
    it('is appended to the FormData of every chunk', async () => {
        vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('hash');
        const bodies: FormData[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
            const key = String(url).split('/').pop();
            if (key === 'upload') bodies.push(init.body as FormData);
            return json(key === 'init' ? { mediaId: '42' } : { ok: true });
        }));
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        const cache = { getItem: vi.fn(async () => null as unknown as ResumeData), setItem: vi.fn(async () => {}) };
        await new ChunkedFileUploader(dispatcher, cache, { chunkSize: 3, concurrency: 1, chunkOtherData: { folder: 'videos', note: new Blob(['x']) } })
            .withFile(new File(['0123456789'], 'a.txt'))
            .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' })
            .upload();
        expect(bodies).toHaveLength(4);
        for (const body of bodies) {
            expect(body.get('folder')).toBe('videos');
            expect(body.get('note')).toBeInstanceOf(Blob);
        }
    });

    it('cannot override a protocol field', () => {
        expect(() => createChunkFormData(new Blob(['x']), {
            chunkIndex: 0, totalChunks: 1, mediaId: '1', fileName: 'a', fileSize: 1, fileHash: 'h',
            metadata: { chunkIndex: '9' }
        })).toThrow(TypeError);
    });
});

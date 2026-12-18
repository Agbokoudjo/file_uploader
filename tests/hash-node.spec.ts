import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { ResumeData, UploadState } from '../src/types';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('file hash without FileReader (Node.js)', () => {
    it('FileReader does not exist here, and the hash is the SHA-256 of the first 1 MB', async () => {
        expect(typeof (globalThis as any).FileReader).toBe('undefined');
        const content = Buffer.alloc(1024 * 1024 + 500, 7);
        const expected = createHash('sha256').update(content.subarray(0, 1024 * 1024)).digest('hex');
        expect(await FileUtils.generateFileHash(new Blob([content]))).toBe(expected);
    });

    it('a complete upload works in Node.js with the real hash (nothing mocked)', async () => {
        const hashes: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
            const key = String(url).split('/').pop();
            if (key === 'init') hashes.push(JSON.parse(String(init.body)).fileHash);
            return new Response(JSON.stringify(key === 'init' ? { mediaId: '42' } : { ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }));
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        const cache = { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) };
        const uploader = new ChunkedFileUploader(dispatcher, cache as any, { chunkSize: 4, concurrency: 2 })
            .withFile(new File(['0123456789'], 'a.txt'))
            .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
        await uploader.upload();
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(hashes[0]).toBe(createHash('sha256').update('0123456789').digest('hex'));
    });
});

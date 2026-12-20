import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { createChunkFormData } from '../src/utils';
import { ResumeData } from '../src/types';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const endpoints = { init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' };
const cache = { getItem: vi.fn(async () => null as unknown as ResumeData), setItem: vi.fn(async () => {}) };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function run(options: object) {
    const bodies: FormData[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const key = String(url).split('/').pop();
        if (key === 'upload') bodies.push(init.body as FormData);
        return json(key === 'init' ? { mediaId: '42' } : { ok: true });
    }));
    const dispatcher = new NodeEventDispatcher();
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
    await new ChunkedFileUploader(dispatcher, cache, { chunkSize: 3, concurrency: 1, ...options })
        .withFile(new File(['0123456789'], 'a.txt')).withEndpoints(endpoints).upload();
    return bodies;
}

describe('chunkHash', () => {
    it('sends the real SHA-256 of every chunk when enabled', async () => {
        const bodies = await run({ chunkHash: true });
        expect(bodies).toHaveLength(4);
        const parts = ['012', '345', '678', '9'];
        bodies.forEach((body, i) => {
            expect(body.get('chunkHash')).toBe(createHash('sha256').update(parts[i]!).digest('hex'));
        });
    });

    it('is not sent by default', async () => {
        const bodies = await run({});
        for (const body of bodies) expect(body.has('chunkHash')).toBe(false);
    });

    it('is a reserved field name', () => {
        expect(() => createChunkFormData(new Blob(['x']), {
            chunkIndex: 0, totalChunks: 1, mediaId: '1', fileName: 'a', fileSize: 1, fileHash: 'h',
            metadata: { chunkHash: 'x' }
        })).toThrow(TypeError);
    });
});

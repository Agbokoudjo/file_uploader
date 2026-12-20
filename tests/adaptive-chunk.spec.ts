import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { ResumeData } from '../src/types';

const MB = 1024 * 1024;
const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const endpoints = { init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' };
const cache = { getItem: vi.fn(async () => null as unknown as ResumeData), setItem: vi.fn(async () => {}) };
const bigFile = (name = 'big.bin') => new File([new Uint8Array(5 * MB)], name);

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function server(delayMs = 0) {
    const sizes: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const key = String(url).split('/').pop();
        if (key === 'upload') {
            if (delayMs) await new Promise(r => setTimeout(r, delayMs));
            sizes.push(Number((init.body as FormData).get('chunkSize')));
        }
        return json(key === 'init' ? { mediaId: '1' } : { ok: true });
    }));
    return sizes;
}

function uploader(options: object) {
    const dispatcher = new NodeEventDispatcher();
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
    return new ChunkedFileUploader(dispatcher, cache, { concurrency: 1, ...options }).withEndpoints(endpoints);
}

describe('calculateAdaptiveChunkSize', () => {
    it('targets the wanted duration, rounded to 256 KB and clamped', () => {
        expect(FileUtils.calculateAdaptiveChunkSize(1_000_000, { targetChunkSeconds: 2 })).toBe(2_097_152);
        expect(FileUtils.calculateAdaptiveChunkSize(10, {})).toBe(1 * MB);                 // very slow: minimum
        expect(FileUtils.calculateAdaptiveChunkSize(1e9, {})).toBe(100 * MB);              // very fast: maximum
        expect(FileUtils.calculateAdaptiveChunkSize(1e9, { maxChunkSize: 8 * MB })).toBe(8 * MB);
    });
});

describe('adaptiveChunkSize option', () => {
    it('uses speedMbps for the first upload', async () => {
        const sizes = server();
        // 8 Mbps = 1 000 000 bytes/s, 2 s target -> 2 097 152 bytes
        await uploader({ adaptiveChunkSize: { targetChunkSeconds: 2 }, speedMbps: 8 }).withFile(bigFile()).upload();
        expect(sizes[0]).toBe(2_097_152);
    });

    it('an explicit chunkSize always wins', async () => {
        const sizes = server();
        await uploader({ adaptiveChunkSize: true, speedMbps: 8, chunkSize: 2 * MB }).withFile(bigFile()).upload();
        expect(sizes[0]).toBe(2 * MB);
    });

    it('without a known speed it behaves as before (size tables)', async () => {
        const sizes = server();
        await uploader({ adaptiveChunkSize: true }).withFile(bigFile()).upload();
        expect(sizes).toEqual([5 * MB]); // 5 MB file < 50 MB default chunk
    });

    it('learns from the previous upload of the same uploader', async () => {
        const sizes = server(100);
        const u = uploader({ adaptiveChunkSize: { targetChunkSeconds: 1, minChunkSize: 256 * 1024 }, chunkSize: undefined, speedMbps: 0.1 });
        // 0.1 Mbps -> 12 500 B/s -> minimum 256 KB per chunk on the first upload
        await u.withFile(bigFile('one.bin')).upload();
        expect(sizes[0]).toBe(256 * 1024);
        const speed = u.getMeasuredSpeed()!;
        expect(speed).toBeGreaterThan(500_000); // 20 chunks of 256 KB in ~2 s
        sizes.length = 0;
        await u.withFile(bigFile('two.bin')).upload();
        expect(sizes[0]).toBe(FileUtils.calculateAdaptiveChunkSize(speed, { targetChunkSeconds: 1, minChunkSize: 256 * 1024 }));
        expect(sizes[0]).toBeGreaterThan(256 * 1024);
    });
});

/**
 * Runs the examples of the documentation, so the documentation cannot drift away from the code.
 * Cache adapters are extracted from docs/resume-and-cache.md and executed as written.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { openAsBlob } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import ts from 'typescript';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { DefaultUploadResumeCacheAdapter } from '../src/cache';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { HttpFileUploaderEvents, UploadProgressEvent, UploadMediaCompleteEvent } from '../src/events';
import { ResumeData, UploadState } from '../src/types';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const endpoints = { init: 'https://api.example.com/upload/init', upload: 'https://api.example.com/upload/chunk', finalize: 'https://api.example.com/upload/finalize' };

function serverStub() {
    const chunks: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const key = String(url).split('/').pop();
        if (key === 'init') return json({ mediaId: '5f2c9a0e7b1d4c3a8e6f1b2d3c4a5e6f' }, 201);
        if (key === 'chunk') { chunks.push(Number((init.body as FormData).get('chunkIndex'))); return json({ received: true }); }
        return json({ success: true, fileUrl: 'https://cdn.example.com/videos/video.mp4' });
    }));
    return chunks;
}

function docBlocks(file: string): string[] {
    const text = readFileSync(join(__dirname, '..', 'docs', file), 'utf8');
    return [...text.matchAll(/```typescript\n([\s\S]*?)```/g)].map((m) => m[1]);
}

/** Turns a documented class into a runnable one. `imports` are given as arguments. */
function loadClass(code: string, className: string, imports: Record<string, unknown>): any {
    const body = code.split('\n').filter((l) => !/^\s*import\s/.test(l)).join('\n');
    const js = ts.transpileModule(body, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const names = Object.keys(imports);
    return new Function(...names, `${js}\nreturn ${className};`)(...Object.values(imports));
}

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Getting started', () => {
    it('step 5: progress bar, completion event, and the finalize answer is readable as documented', async () => {
        serverStub();
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        const percentages: number[] = [];
        let fileUrl: string | undefined;
        dispatcher.addListener(HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS, (e: UploadProgressEvent) => { percentages.push(e.percentage); });
        dispatcher.addListener(HttpFileUploaderEvents.UPLOAD_COMPLETE, (e: UploadMediaCompleteEvent) => { fileUrl = e.finalizeUploadHttpResponse.data.fileUrl; });

        const uploader = new ChunkedFileUploader(dispatcher, new DefaultUploadResumeCacheAdapter(), { concurrency: 3, maxRetries: 3, autoSave: true, chunkSize: 4 });
        await uploader.withFile(new File(['0123456789'], 'video.mp4')).withEndpoints(endpoints).upload();

        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(percentages.at(-1)).toBe(100);
        expect(fileUrl).toBe('https://cdn.example.com/videos/video.mp4');
    });

    it('section 6: a File built with fs.openAsBlob uploads from Node.js with a Map cache', async () => {
        const chunks = serverStub();
        const dir = mkdtempSync(join(tmpdir(), 'up-'));
        const path = join(dir, 'holiday.mp4');
        writeFileSync(path, '0123456789');
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        const store = new Map<string, ResumeData>();
        const cache = {
            getItem: async (key: string) => store.get(key) ?? null,
            setItem: async (key: string, data: ResumeData) => { store.set(key, data); },
            removeItem: async (key: string) => { store.delete(key); }
        };
        const file = new File([await openAsBlob(path)], basename(path));
        await new ChunkedFileUploader(dispatcher, cache, { concurrency: 3, chunkSize: 4, autoSave: true }).withFile(file).withEndpoints(endpoints).upload();
        expect(chunks.sort()).toEqual([0, 1, 2]);
        expect(store.size).toBe(0); // removed after success
    });
});

describe('Resume and cache: adapters from the documentation', () => {
    const data: ResumeData = { fileId: '42', fileName: 'a.txt', fileSize: 10, uploadedChunks: 1, lastChunkIndex: 0, lastBytePosition: 3, chunkSize: 3, concurrency: 1, uploadedChunkIndexes: [0], lastModified: 1000 };
    const block = (needle: string) => docBlocks('resume-and-cache.md').find((b) => b.includes(needle))!;

    it('LocalStorageCache round-trips and returns null when missing', async () => {
        const mem = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } });
        const Cls = loadClass(block('class LocalStorageCache'), 'LocalStorageCache', {});
        const cache = new Cls();
        expect(await cache.getItem('upload_a.txt')).toBeNull();
        await cache.setItem('upload_a.txt', data);
        expect(await cache.getItem('upload_a.txt')).toEqual(data);
        await cache.removeItem('upload_a.txt');
        expect(await cache.getItem('upload_a.txt')).toBeNull();
    });

    it('FileSystemCache round-trips, and a hostile file name cannot write outside its folder', async () => {
        const root = mkdtempSync(join(tmpdir(), 'cache-'));
        const fs = await import('node:fs/promises');
        const path = await import('node:path');
        const Cls = loadClass(block('class FileSystemCache'), 'FileSystemCache', { fs, path });
        const dir = join(root, 'inner');
        const cache = new Cls(dir);
        await new Promise((r) => setTimeout(r, 20)); // the constructor creates the folder
        expect(await cache.getItem('upload_a.txt')).toBeNull();
        await cache.setItem('upload_a.txt', data);
        expect(await cache.getItem('upload_a.txt')).toEqual(data);

        await cache.setItem('upload_../../evil', data);
        expect(existsSync(join(root, 'evil.json'))).toBe(false);
        expect(readdirSync(root)).toEqual(['inner']);
        await cache.removeItem('upload_a.txt');
        expect(await cache.getItem('upload_a.txt')).toBeNull();
    });
});

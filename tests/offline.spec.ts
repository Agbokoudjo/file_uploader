import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { HttpFileUploaderEvents } from '../src/events';
import { NetworkStatusEvent } from '../src/events/state';
import { UploadState, ResumeData } from '../src/types';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const endpoints = { init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' };
const cache = { getItem: vi.fn(async () => null as unknown as ResumeData), setItem: vi.fn(async () => {}) };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup(options: object = {}, simulateOffline = true) {
    let online = true;
    let dispatcher!: NodeEventDispatcher;
    const network = {
        dispatchEvent: (e: Event) => dispatcher.dispatch(new NetworkStatusEvent(e.type === 'online'),
            e.type === 'online' ? HttpFileUploaderEvents.NETWORK_ONLINE : HttpFileUploaderEvents.NETWORK_OFFLINE)
    };
    const sent: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        const key = String(url).split('/').pop();
        if (key === 'upload') {
            if (!online) throw new TypeError('Failed to fetch');
            if (!simulateOffline) await wait(40); // slow server: the upload is still running when the test pauses it
            sent.push(Number((init.body as FormData).get('chunkIndex')));
            if (simulateOffline && sent.length === 2) { online = false; network.dispatchEvent(new Event('offline')); }
        }
        return json(key === 'init' ? { mediaId: '42' } : { ok: true });
    }));
    dispatcher = new NodeEventDispatcher();
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
    const pauses: string[] = [];
    dispatcher.addListener(HttpFileUploaderEvents.UPLOAD_PAUSED, (e: any) => { pauses.push(e.reason); });
    const uploader = new ChunkedFileUploader(dispatcher, cache, { chunkSize: 2, concurrency: 1, maxRetries: 1, ...options })
        .withFile(new File(['0123456789'], 'a.txt')).withEndpoints(endpoints);
    return { uploader, network, sent, pauses, goOnline: () => { online = true; network.dispatchEvent(new Event('online')); } };
}

describe('pauseWhenOffline', () => {
    it('pauses on offline, resumes on online and completes without using retries', async () => {
        const { uploader, sent, pauses, goOnline } = setup();
        const done = uploader.upload();
        await wait(400);
        expect(uploader.getState()).toBe(UploadState.PAUSED);
        const sentWhileOffline = sent.length;
        await wait(300);
        expect(sent.length).toBe(sentWhileOffline);
        goOnline();
        await done;
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect([...new Set(sent)].sort()).toEqual([0, 1, 2, 3, 4]);
        expect(pauses).toEqual(['offline']);
    });

    it('a pause requested by the user is not undone by online', async () => {
        const { uploader, network } = setup({}, false);
        const done = uploader.upload();
        await wait(20);
        uploader.pause();
        network.dispatchEvent(new Event('online'));
        await wait(300);
        expect(uploader.getState()).toBe(UploadState.PAUSED);
        uploader.resume();
        await done;
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
    });

    it('can be disabled', async () => {
        const { uploader, network } = setup({ pauseWhenOffline: false });
        const done = uploader.upload().catch(e => e);
        const result = await done;
        expect(result).toBeInstanceOf(Error); // offline error uses its only attempt
        expect(uploader.getState()).toBe(UploadState.FAILED);
        void network;
    });

    it('removes its dispatcher listeners when the upload ends', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) =>
            json(String(url).endsWith('init') ? { mediaId: '1' } : { ok: true })));
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        const add = vi.spyOn(dispatcher, 'addListener');
        const remove = vi.spyOn(dispatcher, 'removeListener');
        await new ChunkedFileUploader(dispatcher, cache, { chunkSize: 5 })
            .withFile(new File(['0123456789'], 'a.txt')).withEndpoints(endpoints).upload();
        const names = (spy: typeof add) => spy.mock.calls.map(c => c[0]).filter(n => String(n).startsWith('uploadNetwork')).sort();
        expect(names(add)).toEqual(['uploadNetworkOffline', 'uploadNetworkOnline']);
        expect(names(remove)).toEqual(['uploadNetworkOffline', 'uploadNetworkOnline']);
    });

    it('with pauseWhenOffline false it does not listen at all', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) =>
            json(String(url).endsWith('init') ? { mediaId: '1' } : { ok: true })));
        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        const add = vi.spyOn(dispatcher, 'addListener');
        await new ChunkedFileUploader(dispatcher, cache, { chunkSize: 5, pauseWhenOffline: false })
            .withFile(new File(['0123456789'], 'a.txt')).withEndpoints(endpoints).upload();
        expect(add.mock.calls.some(c => String(c[0]).startsWith('uploadNetwork'))).toBe(false);
    });

    it('needs no global event API: it works in Node.js with events dispatched by the application', async () => {
        const { uploader, goOnline } = setup();
        const done = uploader.upload();
        await wait(400);
        expect(uploader.getState()).toBe(UploadState.PAUSED);
        goOnline();
        await done;
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
    });
});

describe('pause()', () => {
    it('does nothing once the upload is completed', async () => {
        const { uploader } = setup({}, false);
        await uploader.upload();
        uploader.pause();
        expect(uploader.getState()).toBe(UploadState.COMPLETED);
    });
});
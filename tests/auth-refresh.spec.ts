import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { AuthSubscriber, AuthRefreshSubscriber, LoggerSubscriber } from '@wlindabla/http_client';
import { ChunkedFileUploader } from '../src/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import { FileUtils } from '../src/utils';
import { ResumeData, UploadState } from '../src/types';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
beforeEach(() => { vi.spyOn(FileUtils, 'generateFileHash').mockResolvedValue('hash'); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('token expiry during an upload (documented in docs/http-layer.md)', () => {
    it('AuthSubscriber + AuthRefreshSubscriber: a 401 triggers one refresh and the upload completes', async () => {
        let token = 'expired';
        const seen: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
            const key = String(url).split('/').pop()!;
            const auth = new Headers(init.headers).get('authorization');
            seen.push(`${key}:${auth}`);
            if (auth !== 'Bearer fresh') return json({ error: 'expired' }, 401);
            return json(key === 'init' ? { mediaId: '42' } : { ok: true });
        }));

        const dispatcher = new NodeEventDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new AuthSubscriber({ token: () => token, origins: ['https://api.test'] }));
        const refresh = vi.fn(async () => { token = 'fresh'; });
        dispatcher.addSubscriber(new AuthRefreshSubscriber({ origins: ['https://api.test'] }, dispatcher, refresh));
        const logger = { info: vi.fn(), error: vi.fn() };
        dispatcher.addSubscriber(new LoggerSubscriber(logger));

        const cache = { getItem: async () => null as unknown as ResumeData, setItem: async () => {} };
        const uploader = new ChunkedFileUploader(dispatcher, cache, { chunkSize: 5, concurrency: 1 })
            .withFile(new File(['0123456789'], 'a.txt'))
            .withEndpoints({ init: 'https://api.test/init', upload: 'https://api.test/upload', finalize: 'https://api.test/finalize' });
        await uploader.upload();

        expect(uploader.getState()).toBe(UploadState.COMPLETED);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(seen[0]).toBe('init:Bearer expired');
        expect(seen.slice(1).every((s) => s.endsWith('Bearer fresh'))).toBe(true);
        expect(logger.info).toHaveBeenCalled();
    });
});

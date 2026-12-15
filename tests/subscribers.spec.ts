import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '../src/subscribers';
import {
    HttpFileUploaderEvents,
    InitializingUploadEvent,
    FinalizeUploadEvent,
} from '../src/events';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function setup(...answers: (Response | Error)[]) {
    const fetchMock = vi.fn(async () => {
        const answer = answers[Math.min(fetchMock.mock.calls.length - 1, answers.length - 1)]!;
        if (answer instanceof Error) throw answer;
        return answer.clone();
    });
    vi.stubGlobal('fetch', fetchMock);

    const dispatcher = new NodeEventDispatcher();
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
    const failures: string[] = [];
    for (const name of [HttpFileUploaderEvents.INITIALIZE_UPLOAD_FAILURE, HttpFileUploaderEvents.FINALIZE_UPLOAD_FAILURE]) {
        dispatcher.addListener(name, () => { failures.push(name); });
    }
    return { dispatcher, fetchMock, failures };
}

const initEvent = () => new InitializingUploadEvent({
    fileHash: 'h', fileName: 'a.txt', fileSize: 1, fileType: 'text/plain', endpointInit: 'https://api.test/init',
});
const finalizeEvent = () => new FinalizeUploadEvent('https://api.test/finalize', '42', 'h');

afterEach(() => vi.unstubAllGlobals());

describe('upload subscribers', () => {
    it('retries the init POST after a 503', async () => {
        const { dispatcher, fetchMock } = setup(json({}, 503), json({ mediaId: 42 }));
        const event = await dispatcher.dispatchAsync(initEvent(), HttpFileUploaderEvents.INITIALIZE_UPLOAD);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(event.mediaId).toBe('42');
    });

    it.each([
        ['an HTTP error', json({}, 422)],
        ['a missing session id', json({ ok: true })],
    ])('announces an init failure on %s', async (_label, answer) => {
        const { dispatcher, failures } = setup(answer);
        await expect(dispatcher.dispatchAsync(initEvent(), HttpFileUploaderEvents.INITIALIZE_UPLOAD)).rejects.toThrow();
        expect(failures).toEqual([HttpFileUploaderEvents.INITIALIZE_UPLOAD_FAILURE]);
    });

    it.each([
        ['an HTTP 500', json({}, 500), 'HTTP 500'],
        ['a network error', new TypeError('fetch failed'), 'Network error'],
    ])('rejects finalize on %s, with one attempt', async (_label, answer, message) => {
        const { dispatcher, fetchMock, failures } = setup(answer);
        await expect(dispatcher.dispatchAsync(finalizeEvent(), HttpFileUploaderEvents.FINALIZE_UPLOAD)).rejects.toThrow(message);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(failures).toEqual([HttpFileUploaderEvents.FINALIZE_UPLOAD_FAILURE]);
    });
});
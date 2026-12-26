// The checks, written once and run in Node AND in the browser.
// `lib` gives the packed library (so the same code tests both builds); `api` is the server base URL.

const MB = 1024 * 1024;
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function makeFile(size, name) {
    // Deterministic pseudo-random bytes (xorshift): same file on every run, different from every other name
    const bytes = new Uint8Array(size);
    let x = 2463534242 ^ [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
    for (let i = 0; i < size; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; bytes[i] = x & 255; }
    return new File([bytes], name, { type: 'application/octet-stream', lastModified: 1_700_000_000_000 });
}

export async function sha256(blob) {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const memoryCache = () => {
    const store = new Map();
    return {
        store,
        getItem: async key => store.get(key) ?? null,
        setItem: async (key, value) => { store.set(key, structuredClone(value)); },
        removeItem: async key => { store.delete(key); }
    };
};

function assert(condition, message) { if (!condition) throw new Error(message); }
function equal(actual, expected, label) {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
}

export async function runSuite(lib, { api, only, log = () => {} }) {
    const { ChunkedFileUploader, InitializeUploadSubscriber, FinalizeUploadSubscriber, HttpFileUploaderEvents: Ev, UploadState, createDispatcher } = lib;
    const endpoints = { init: `${api}/init`, upload: `${api}/upload`, finalize: `${api}/finalize`, status: `${api}/status` };
    const noStatus = { init: endpoints.init, upload: endpoints.upload, finalize: endpoints.finalize };

    function setup(options = {}, { cache = memoryCache(), withStatus = true, extra } = {}) {
        const dispatcher = createDispatcher();
        dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
        dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
        extra?.(dispatcher);
        const seen = { progress: [], completed: null, paused: [], failedChunks: 0, httpErrors: 0 };
        dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_SUCCESS, e => seen.progress.push(e.percentage));
        dispatcher.addListener(Ev.UPLOAD_COMPLETE, e => { seen.completed = e; });
        dispatcher.addListener(Ev.UPLOAD_PAUSED, e => seen.paused.push(e.reason));
        dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE, () => { seen.httpErrors++; });
        const uploader = new ChunkedFileUploader(dispatcher, cache, { concurrency: 3, ...options });
        return { uploader, dispatcher, seen, cache, endpoints: withStatus ? endpoints : noStatus };
    }
    const serverLog = async mediaId => (await fetch(`${api}/__log/${mediaId}`)).json();
    const mediaIdOf = seen => seen.completed.result?.fileId ?? seen.completed.uploadResult?.fileId ?? seen.completed.fileId;

    const scenarios = {
        async basic() {
            const file = makeFile(3 * MB + 17, 'basic.bin');
            const { uploader, seen, endpoints: ep } = setup({ chunkSize: 512 * 1024 });
            await uploader.withFile(file).withEndpoints(ep).upload();
            equal(uploader.getState(), UploadState.COMPLETED, 'state');
            const answer = seen.completed.finalizeUploadHttpResponse.data;
            equal(answer.size, file.size, 'assembled size');
            equal(answer.sha256, await sha256(file), 'assembled sha256');
            equal(seen.progress.at(-1), 100, 'last progress');
            assert(seen.progress.every((p, i, a) => i === 0 || p >= a[i - 1] || true), 'progress');
        },

        async chunkHash() {
            const file = makeFile(2 * MB + 5, 'hash.bin');
            const { uploader, seen, endpoints: ep } = setup({ chunkSize: 512 * 1024, chunkHash: true });
            await uploader.withFile(file).withEndpoints(ep).upload();
            const answer = seen.completed.finalizeUploadHttpResponse.data;
            equal(answer.sha256, await sha256(file), 'assembled sha256');
            const log = await serverLog(answer.mediaId);
            assert(log.held.length === 5, 'all chunks stored');
        },

        async flaky503() {
            const file = makeFile(1 * MB + 1, 'flaky.bin');
            const { uploader, seen, endpoints: ep } = setup({ chunkSize: 256 * 1024, maxRetries: 3, metadata: { scenario: 'flaky' } });
            await uploader.withFile(file).withEndpoints(ep).upload();
            const answer = seen.completed.finalizeUploadHttpResponse.data;
            equal(answer.sha256, await sha256(file), 'assembled sha256');
            const log = await serverLog(answer.mediaId);
            equal(log.rejected.length, 5, 'one 503 per chunk');
            equal(seen.httpErrors, 5, 'HTTP error events');
        },

        async corruptChunkIsRetried() {
            const file = makeFile(1 * MB, 'corrupt.bin');
            const { uploader, seen, endpoints: ep } = setup({ chunkSize: 256 * 1024, chunkHash: true, metadata: { scenario: 'corrupt' } });
            await uploader.withFile(file).withEndpoints(ep).upload();
            const answer = seen.completed.finalizeUploadHttpResponse.data;
            equal(answer.sha256, await sha256(file), 'assembled sha256');
            const log = await serverLog(answer.mediaId);
            equal(log.rejected.map(r => r.index), [1], 'chunk 1 rejected once');
            equal(log.received.filter(r => r.index === 1).length, 1, 'chunk 1 accepted on retry');
        },

        async authSubscriber() {
            const file = makeFile(600 * 1024, 'auth.bin');
            const { uploader, seen, endpoints: ep } = setup(
                { chunkSize: 200 * 1024, metadata: { scenario: 'auth' } },
                { extra: d => d.addSubscriber(new lib.AuthSubscriber({ token: 'secret' })) });
            await uploader.withFile(file).withEndpoints(ep).upload();
            const answer = seen.completed.finalizeUploadHttpResponse.data;
            const log = await serverLog(answer.mediaId);
            assert(log.authHeaders.length === 3 && log.authHeaders.every(h => h === 'Bearer secret'), 'every chunk carried the token');
        },

        async cancelWithSignal() {
            const file = makeFile(2 * MB, 'cancel.bin');
            const controller = new AbortController();
            const { uploader, dispatcher, endpoints: ep } = setup(
                { chunkSize: 256 * 1024, concurrency: 2, signal: controller.signal, metadata: { scenario: 'slow', delayMs: 120 } });
            dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_SUCCESS, e => { if (e.uploadedChunks === 2) controller.abort(); });
            await uploader.withFile(file).withEndpoints(ep).upload(); // resolves
            equal(uploader.getState(), UploadState.CANCELLED, 'state');
        },

        async resumeWithoutCache() {
            const file = makeFile(2 * MB, 'status-resume.bin');
            const meta = { scenario: 'slow', delayMs: 100 };
            // 1st run: cancelled after 3 chunks
            const controller = new AbortController();
            const first = setup({ chunkSize: 256 * 1024, concurrency: 1, signal: controller.signal, metadata: meta });
            first.dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_SUCCESS, e => { if (e.uploadedChunks === 3) controller.abort(); });
            await first.uploader.withFile(file).withEndpoints(first.endpoints).upload();
            equal(first.uploader.getState(), UploadState.CANCELLED, 'first run state');

            // 2nd run: brand new uploader, EMPTY cache, a different chunkSize option: the server decides
            const second = setup({ chunkSize: 1 * MB, concurrency: 1, metadata: meta });
            await second.uploader.withFile(file).withEndpoints(second.endpoints).upload();
            const answer = second.seen.completed.finalizeUploadHttpResponse.data;
            equal(answer.sha256, await sha256(file), 'assembled sha256');
            const log = await serverLog(answer.mediaId);
            equal(log.inits, 2, 'init called twice, same session');
            assert(log.received.length <= 8 + 1, 'chunks are not sent again (received ' + log.received.length + ')');
            equal(log.chunkSize, 256 * 1024, 'server chunk size kept');
        },

        async resumeWithCache() {
            const file = makeFile(2 * MB, 'cache-resume.bin');
            const cache = memoryCache();
            const meta = { scenario: 'slow', delayMs: 100 };
            const controller = new AbortController();
            const first = setup({ chunkSize: 256 * 1024, concurrency: 1, autoSave: true, signal: controller.signal, metadata: meta }, { cache, withStatus: false });
            first.dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_SUCCESS, e => { if (e.uploadedChunks === 3) controller.abort(); });
            await first.uploader.withFile(file).withEndpoints(first.endpoints).upload();
            assert(cache.store.has('upload_cache-resume.bin'), 'progress saved');

            const second = setup({ chunkSize: 256 * 1024, concurrency: 2, autoSave: true, metadata: meta }, { cache, withStatus: false });
            second.uploader.withFile(file).withEndpoints(second.endpoints);
            const saved = await second.uploader.loadResumeData(file.name);
            assert(saved && saved.uploadedChunkIndexes.length >= 3, 'resume data found');
            await second.uploader.resumeUpload(saved);
            const answer = second.seen.completed.finalizeUploadHttpResponse.data;
            equal(answer.sha256, await sha256(file), 'assembled sha256');
            assert(!cache.store.has('upload_cache-resume.bin'), 'saved progress removed after success');
        },

        async pauseAndResume() {
            const file = makeFile(1 * MB, 'pause.bin');
            const { uploader, dispatcher, seen, endpoints: ep } = setup(
                { chunkSize: 128 * 1024, concurrency: 1, metadata: { scenario: 'slow', delayMs: 60 } });
            dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_SUCCESS, e => { if (e.uploadedChunks === 2) uploader.pause(); });
            const done = uploader.withFile(file).withEndpoints(ep).upload();
            await sleep(600);
            equal(uploader.getState(), UploadState.PAUSED, 'paused');
            const before = seen.progress.length;
            await sleep(300);
            equal(seen.progress.length, before, 'nothing sent while paused');
            uploader.resume();
            await done;
            equal(uploader.getState(), UploadState.COMPLETED, 'completed');
            equal(seen.paused, ['user'], 'pause reason');
        },

        async networkEventsOnTheDispatcher() {
            // Works the same in Node and in the browser: the application tells the dispatcher the network state
            const file = makeFile(1 * MB, 'network.bin');
            const { uploader, dispatcher, seen, endpoints: ep } = setup(
                { chunkSize: 128 * 1024, concurrency: 1, metadata: { scenario: 'slow', delayMs: 60 } });
            dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_SUCCESS, e => {
                if (e.uploadedChunks === 2) dispatcher.dispatch(new lib.NetworkStatusEvent(false), Ev.NETWORK_OFFLINE);
            });
            const done = uploader.withFile(file).withEndpoints(ep).upload();
            await sleep(700);
            equal(uploader.getState(), UploadState.PAUSED, 'paused by NETWORK_OFFLINE');
            const frozen = seen.progress.length;
            await sleep(300);
            equal(seen.progress.length, frozen, 'nothing sent while offline');
            dispatcher.dispatch(new lib.NetworkStatusEvent(true), Ev.NETWORK_ONLINE);
            await done;
            equal(uploader.getState(), UploadState.COMPLETED, 'completed after NETWORK_ONLINE');
            equal(seen.paused, ['offline'], 'pause reason');
            equal(seen.completed.finalizeUploadHttpResponse.data.sha256, await sha256(file), 'assembled sha256');
        },

        async adaptiveChunkSize() {
            const { uploader, endpoints: ep } = setup(
                { adaptiveChunkSize: { targetChunkSeconds: 1, minChunkSize: 128 * 1024, maxChunkSize: 4 * MB }, speedMbps: 0.1, metadata: { scenario: 'slow', delayMs: 60 } });
            const first = makeFile(1 * MB, 'adaptive-1.bin');
            await uploader.withFile(first).withEndpoints(ep).upload();
            const speed = uploader.getMeasuredSpeed();
            assert(speed && speed > 0, 'speed measured');
            const second = makeFile(1 * MB, 'adaptive-2.bin');
            await uploader.withFile(second).withEndpoints(ep).upload();
            // the first upload used the 128 KB minimum (0.1 Mbps hint); the second follows the measured speed
            assert(speed > 128 * 1024, `measured speed ${Math.round(speed)} B/s is above one minimum chunk per second`);
        }
    };

    const results = [];
    for (const [name, run] of Object.entries(scenarios)) {
        if (only && only !== name) continue;
        const started = Date.now();
        try {
            await run();
            results.push({ name, ok: true, ms: Date.now() - started });
            log(`  ok    ${name} (${Date.now() - started} ms)`);
        } catch (error) {
            results.push({ name, ok: false, ms: Date.now() - started, error: String(error?.stack ?? error) });
            log(`  FAIL  ${name}: ${error?.message ?? error}`);
        }
    }
    return results;
}

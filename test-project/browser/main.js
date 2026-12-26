// Bundled with the INSTALLED package (scripts/build-browser.mjs), then served by the test server.
import { BrowserEventDispatcher } from '@wlindabla/event_dispatcher';
import { ChunkedFileUploader } from '@wlindabla/file_uploader/core';
import { DefaultUploadResumeCacheAdapter } from '@wlindabla/file_uploader/cache';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '@wlindabla/file_uploader/subscribers';
import { HttpFileUploaderEvents } from '@wlindabla/file_uploader/events';
import { NetworkStatusEvent } from '@wlindabla/file_uploader/events';
import { UploadState } from '@wlindabla/file_uploader/types';
import { bridgeNetworkEvents } from '@wlindabla/file_uploader/utils';
import { AuthSubscriber } from '@wlindabla/http_client';
import { runSuite, makeFile, sha256 } from '../shared/suite.mjs';

const Ev = HttpFileUploaderEvents;
const lib = {
    ChunkedFileUploader, InitializeUploadSubscriber, FinalizeUploadSubscriber,
    HttpFileUploaderEvents, UploadState, AuthSubscriber, NetworkStatusEvent,
    createDispatcher: () => new BrowserEventDispatcher(window)
};

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
// The page is opened on "localhost", the API is called on "127.0.0.1": two origins, so real CORS
const api = `http://127.0.0.1:${location.port}`;
const endpoints = (withStatus) => ({
    init: `${api}/init`, upload: `${api}/upload`, finalize: `${api}/finalize`, ...(withStatus ? { status: `${api}/status` } : {})
});
$('origin').textContent = location.origin;
$('api').textContent = api;

// ---- network indicator
const showNet = () => { $('net').textContent = navigator.onLine ? 'online' : 'offline'; $('net').className = `badge ${navigator.onLine ? 'online' : 'offline'}`; };
addEventListener('online', showNet); addEventListener('offline', showNet); showNet();

// ---- ONE dispatcher for the page, subscribers registered once, window online/offline bridged once
const dispatcher = lib.createDispatcher();
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
bridgeNetworkEvents(dispatcher);
const cache = new DefaultUploadResumeCacheAdapter();

// ---- manual upload panel
let uploader = null;
let controller = null;
let completed = null;
let started = 0;
const events = $('events');
const logEvent = line => { events.textContent += `${new Date().toLocaleTimeString()}  ${line}\n`; events.scrollTop = events.scrollHeight; };
const setButtons = (running, paused) => {
    $('start').disabled = running || !$('file').files[0];
    $('pause').disabled = !running || paused;
    $('resume').disabled = !running || !paused;
    $('cancel').disabled = !running;
    $('fromCache').disabled = running || !$('file').files[0];
};
const mb = n => (n / 1024 / 1024).toFixed(1);

let lastProgress = 0;
dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_SUCCESS, e => {
    $('bar').value = e.percentage;
    const seconds = Math.max((Date.now() - started) / 1000, 0.001);
    $('stats').textContent = `${uploader?.getState()} · ${e.percentage}% · chunk ${e.uploadedChunks}/${e.totalChunks} · ${mb(e.uploadedBytes / seconds)} MB/s`;
    if (Date.now() - lastProgress > 300 || e.percentage === 100) { lastProgress = Date.now(); logEvent(`progress ${e.percentage}% (${e.uploadedChunks}/${e.totalChunks})`); }
});
for (const [name, label] of [[Ev.UPLOAD_PAUSED, 'paused'], [Ev.UPLOAD_RESUMED, 'resumed'], [Ev.UPLOAD_CANCELLED, 'cancelled'],
    [Ev.MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE, 'chunk got an HTTP error (retry)'], [Ev.MEDIA_CHUNK_UPLOAD_FAILED, 'chunk failed (network)'],
    [Ev.NETWORK_OFFLINE, 'NETWORK_OFFLINE'], [Ev.NETWORK_ONLINE, 'NETWORK_ONLINE']]) {
    dispatcher.addListener(name, e => {
        const extra = e?.reason ? ` (${e.reason})` : (e?.status ? ` ${e.status}` : '');
        logEvent(`${label}${extra}`);
        if (name === Ev.UPLOAD_PAUSED) { setButtons(true, true); $('stats').textContent = `paused${extra}`; }
        if (name === Ev.UPLOAD_RESUMED) setButtons(true, false);
    });
}
dispatcher.addListener(Ev.UPLOAD_COMPLETE, e => { completed = e; });

function newUploader(file) {
    controller = new AbortController();
    const adaptive = $('adaptive').checked;
    return new ChunkedFileUploader(dispatcher, cache, {
        chunkSize: adaptive ? undefined : Math.round(Number($('chunkMb').value) * 1024 * 1024),
        adaptiveChunkSize: adaptive ? { minChunkSize: 1024 * 1024, maxChunkSize: 64 * 1024 * 1024 } : undefined,
        concurrency: Number($('concurrency').value),
        chunkHash: $('chunkHash').checked,
        autoSave: !$('status').checked,
        signal: controller.signal,
        metadata: { scenario: $('scenario').value }
    }).withFile(file).withEndpoints(endpoints($('status').checked));
}

async function finish(file) {
    const state = uploader.getState();
    setButtons(false, false);
    if (state === UploadState.CANCELLED) { $('stats').textContent = 'cancelled: press Start again to resume'; return; }
    const answer = completed?.finalizeUploadHttpResponse?.data;
    $('stats').textContent = `${state} in ${((Date.now() - started) / 1000).toFixed(1)} s`;
    if (!answer) return;
    let check = 'SHA-256 of your file not computed (file larger than 200 MB: compare with sha256sum)';
    if (file.size <= 200 * 1024 * 1024) check = (await sha256(file)) === answer.sha256 ? '<span class="ok">IDENTICAL to your file</span>' : '<span class="ko">DIFFERENT from your file</span>';
    $('result').innerHTML = `<p>Server: ${answer.size} bytes · sha256 <code>${answer.sha256}</code><br>Saved as <code>${answer.path}</code><br>${check}</p>`;
}

async function run(file, resumeFromCache) {
    $('result').innerHTML = ''; completed = null; started = Date.now();
    uploader = newUploader(file);
    setButtons(true, false);
    logEvent(`start ${file.name} (${mb(file.size)} MB)`);
    try {
        if (resumeFromCache) {
            const saved = await uploader.loadResumeData(file.name);
            if (!saved) { logEvent('no progress saved in this browser for this file'); setButtons(false, false); return; }
            logEvent(`resuming from the local cache: ${saved.uploadedChunkIndexes.length} chunks saved`);
            await uploader.resumeUpload(saved);
        } else {
            await uploader.upload();
        }
        await finish(file);
    } catch (error) {
        logEvent(`FAILED: ${error.message}`); $('stats').textContent = `failed: ${error.message}`; setButtons(false, false);
    }
}
$('file').addEventListener('change', () => { const f = $('file').files[0]; $('stats').textContent = f ? `${f.name} · ${mb(f.size)} MB` : 'Choose a file.'; setButtons(false, false); });
$('start').onclick = () => run($('file').files[0], false);
$('fromCache').onclick = () => run($('file').files[0], true);
$('pause').onclick = () => { uploader.pause(); };
$('resume').onclick = () => { uploader.resume(); };
$('cancel').onclick = () => controller.abort();

// ---- automated checks
const results = $('results');
async function runChecks() {
    results.innerHTML = ''; $('summary').textContent = 'running...';
    const out = await runSuite(lib, { api, only: params.get('only') ?? undefined });
    for (const r of out) {
        const li = document.createElement('li'); li.className = r.ok ? 'ok' : 'ko';
        li.textContent = `${r.name} (${r.ms} ms)${r.ok ? '' : ' - ' + r.error.split('\n')[0]}`;
        results.appendChild(li);
    }
    const failed = out.filter(r => !r.ok).length;
    $('summary').textContent = `${out.length - failed}/${out.length} passed`; $('summary').className = failed ? 'ko' : 'ok';
    window.__results = out; window.__finished = true;
}
$('runChecks').onclick = runChecks;
if (params.has('auto')) runChecks();

// Hooks used by scripts/browser-e2e.mjs for the real offline test (Playwright switches the network off)
window.__startSlowUpload = () => {
    window.__paused = []; window.__resumed = 0;
    dispatcher.addListener(Ev.UPLOAD_PAUSED, e => window.__paused.push(e.reason));
    dispatcher.addListener(Ev.UPLOAD_RESUMED, () => { window.__resumed++; });
    uploader = new ChunkedFileUploader(dispatcher, cache,
        { chunkSize: 128 * 1024, concurrency: 1, maxRetries: 1, metadata: { scenario: 'slow', delayMs: 200 } })
        .withFile(makeFile(1024 * 1024, 'offline.bin')).withEndpoints(endpoints(false));
    window.__uploader = uploader;
    window.__done = uploader.upload().then(() => 'done', e => `error: ${e.message}`);
};
window.__state = () => window.__uploader?.getState();
setButtons(false, false);

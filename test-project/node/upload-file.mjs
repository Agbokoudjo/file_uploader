// node/upload-file.mjs  -  uploads ONE real file from Node.js with the installed library.
//
//   npm run upload -- /home/iwas/Téléchargements/entreprise.mp4
//   npm run upload -- ./video.mp4 --chunk-size 8 --concurrency 4 --chunk-hash
//
// Options (all optional):
//   --api URL            upload API (default http://127.0.0.1:3100). Without it, the script uses the API
//                        already running on that address, or starts one itself for the time of the upload.
//   --chunk-size MB      chunk size in megabytes (default 5)
//   --concurrency N      chunks sent at the same time (default 3)
//   --chunk-hash         send the SHA-256 of every chunk (the server verifies it)
//   --adaptive           adaptive chunk size (aims at 10 s per chunk, starts from --speed)
//   --speed MBPS         speed hint in megabits per second for the first chunk size
//   --no-status          do not use the status endpoint (resume then needs a local cache: not used here)
//   --scenario NAME      normal | flaky | corrupt | slow   (failures injected by the test server)
//   --cancel-after N     abort the upload after N chunks, to test the resume: run the same command again
//
// Ctrl+C cancels cleanly. Run the same command again: only the missing chunks are sent
// (needs the API to stay up: `npm run server` in another terminal).
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { openAsBlob as openBlob } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, resolve } from 'node:path';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '@wlindabla/file_uploader/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '@wlindabla/file_uploader/subscribers';
import { HttpFileUploaderEvents as Ev } from '@wlindabla/file_uploader/events';
import { UploadState } from '@wlindabla/file_uploader/types';
import { startServer } from '../server/server.mjs';

const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const value = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const path = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['chunk-hash', 'adaptive', 'no-status'].includes(args[i - 1].slice(2))));
if (!path) { console.error('Usage: npm run upload -- /path/to/file [--chunk-size MB] [--concurrency N] [--chunk-hash] [--cancel-after N]'); process.exit(2); }

const filePath = resolve(path);
const info = await stat(filePath).catch(() => null);
if (!info?.isFile()) { console.error(`Not a file: ${filePath}`); process.exit(2); }

const mb = n => (n / 1024 / 1024).toFixed(1);
const api = value('api', 'http://127.0.0.1:3100');
let ownServer = null;
const reachable = await fetch(`${api}/__state`).then(() => true, () => false);
if (!reachable) {
    if (value('api')) { console.error(`Cannot reach ${api}`); process.exit(2); }
    ownServer = await startServer(Number(new URL(api).port));
    console.log(`(no API running: started one on ${api} for this upload. Resume after a restart needs 'npm run server' in another terminal.)`);
}

// ONE dispatcher for the application, subscribers registered once
const dispatcher = new NodeEventDispatcher();
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));

const controller = new AbortController();
process.on('SIGINT', () => { console.log('\nCtrl+C: cancelling...'); controller.abort(); });

const cancelAfter = Number(value('cancel-after', 0));
const started = Date.now();
let lastLine = 0;
let completed = null;
dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_SUCCESS, e => {
    if (cancelAfter && e.uploadedChunks >= cancelAfter) controller.abort();
    if (Date.now() - lastLine < 200 && e.percentage < 100) return;
    lastLine = Date.now();
    const seconds = (Date.now() - started) / 1000;
    process.stdout.write(`\r  ${String(e.percentage).padStart(3)}%  ${e.uploadedChunks}/${e.totalChunks} chunks  ${mb(e.uploadedBytes / Math.max(seconds, 0.001))} MB/s   `);
});
dispatcher.addListener(Ev.MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE, e => console.log(`\n  chunk answered HTTP ${e.status ?? e.response?.status ?? '?'}, will retry`));
dispatcher.addListener(Ev.UPLOAD_COMPLETE, e => { completed = e; });

const file = new File([await openBlob(filePath)], basename(filePath), { lastModified: info.mtimeMs }); // lazy: the file is NOT read into memory
const chunkSize = Math.round(Number(value('chunk-size', 5)) * 1024 * 1024);
const uploader = new ChunkedFileUploader(dispatcher, { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }, {
    chunkSize: flag('adaptive') ? undefined : chunkSize,
    adaptiveChunkSize: flag('adaptive') ? { minChunkSize: 1024 * 1024, maxChunkSize: 64 * 1024 * 1024 } : undefined,
    speedMbps: value('speed') ? Number(value('speed')) : undefined,
    concurrency: Number(value('concurrency', 3)),
    chunkHash: flag('chunk-hash'),
    signal: controller.signal,
    metadata: { scenario: value('scenario', 'normal') }
});

console.log(`File     ${filePath}`);
console.log(`Size     ${mb(info.size)} MB`);
console.log(`API      ${api}   chunk ${flag('adaptive') ? 'adaptive' : mb(chunkSize) + ' MB'}, concurrency ${value('concurrency', 3)}, chunkHash ${flag('chunk-hash')}`);
const endpoints = { init: `${api}/init`, upload: `${api}/upload`, finalize: `${api}/finalize` };
if (!flag('no-status')) endpoints.status = `${api}/status`;

let exitCode = 0;
try {
    await uploader.withFile(file).withEndpoints(endpoints).upload();
    process.stdout.write('\n');
    if (uploader.getState() === UploadState.CANCELLED) {
        console.log('Cancelled. Run the same command again to resume: only the missing chunks are sent.');
        exitCode = 130;
    } else {
        const answer = completed.finalizeUploadHttpResponse.data;
        console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)} s`);
        console.log(`Server   ${answer.size} bytes, sha256 ${answer.sha256}`);
        console.log(`Saved as ${answer.path}`);
        process.stdout.write('Checking the SHA-256 of your file... ');
        const hash = createHash('sha256');
        for await (const part of createReadStream(filePath)) hash.update(part);
        const local = hash.digest('hex');
        if (local === answer.sha256 && answer.size === info.size) console.log('IDENTICAL: the server file is the same as yours');
        else { console.log(`DIFFERENT (yours ${local})`); exitCode = 1; }
    }
} catch (error) {
    console.error(`\nUpload failed: ${error?.message ?? error}`);
    exitCode = 1;
} finally {
    await ownServer?.close();
}
process.exit(exitCode);

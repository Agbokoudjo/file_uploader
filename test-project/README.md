# test-project

Real-world checks of `@wlindabla/file_uploader`. Nothing here imports the source code: the library is
**packed like npm would publish it and installed**, then used against a real upload API from Node
(ESM and CommonJS) and from a browser page. If something is wrong with the published package (exports,
typings, bundling, CORS...), this is where it shows.

```
test-project/
  server/server.mjs          Upload API written with Node only (init, chunk, status, finalize). Chunks go to disk,
                             the assembled file is kept. Injects failures: 503, corrupted chunk, slow, 401
  shared/suite.mjs           The checks, written once, run in Node AND in the browser
  node/upload-file.mjs       Uploads ONE real file you choose (npm run upload -- /path/file.mp4)
  node/run.mjs               Runs the shared checks from Node (ESM)
  node/exports-check.mjs     Imports every entry point of the package (ESM)
  node/cjs-check.cjs         Same package from a CommonJS project, plus a real upload
  browser/                   Page: pick YOUR file + the automated checks (real CORS)
  scripts/                   setup, pack, build-browser, browser-e2e, test-all
```

## Use

From the folder of the library (the parent of `test-project/`), build it, then:

```bash
yarn build                 # the parent folder: produces dist/
cd test-project
npm run setup              # packs the library, installs it here (+ Chromium for the browser test)
npm run test:all           # Node checks (ESM), entry points, CommonJS
npm run test:all -- --browser   # the same + Chromium (real CORS, real offline, the file panel)
```

After every change of the library: `yarn build`, then `npm run setup` again.

## Upload a real file from Node.js

```bash
npm run upload -- "/home/iwas/Téléchargements/entreprise.mp4"
```

The script reads the file lazily (a video of several GB is not loaded in memory), shows the progress, then
compares the SHA-256 of the file saved by the server with the SHA-256 of yours.

| Option | Meaning |
|---|---|
| `--chunk-size 8` | chunk size in MB (default 5) |
| `--concurrency 4` | chunks sent at the same time (default 3) |
| `--chunk-hash` | send the SHA-256 of every chunk, the server verifies it |
| `--adaptive` `--speed 40` | adaptive chunk size, starting from a 40 Mbps hint |
| `--no-status` | do not use the status endpoint |
| `--scenario flaky` | `normal`, `flaky` (503 once per chunk), `corrupt` (needs `--chunk-hash`), `slow` |
| `--cancel-after 6` | abort after 6 chunks, to test the resume |
| `--api http://127.0.0.1:3100` | another API (default: the one on port 3100, or one started for the upload) |

**Test the resume** (two terminals):

```bash
npm run server                                   # terminal 1: keeps the sessions
npm run upload -- ./entreprise.mp4 --scenario slow --cancel-after 6
npm run upload -- ./entreprise.mp4 --scenario slow     # terminal 2: only the missing chunks are sent
```

Ctrl+C also cancels cleanly. The files received by the server are in `$TMPDIR/file-uploader-test-uploads`
(`UPLOAD_DIR=/some/dir npm run server` to change it; the path is printed at the end of an upload).

## Upload a real file from the browser

```bash
npm run build:browser      # bundles browser/main.js with the INSTALLED library
npm run server             # http://localhost:3100
```

Open <http://localhost:3100>, choose a file in **Upload your own file** and press Start. The page is served by
`localhost` and calls the API on `127.0.0.1`: two origins, so the browser applies real CORS.

Things to try: **Cancel** then **Start** again (only the missing chunks are sent); with *slow*, DevTools →
Network → **Offline** (the upload pauses by itself, back online it continues); reload the page in the middle and
Start again; untick *status endpoint* to resume from the local cache with **Resume from local cache**.
The panel **Automated checks** runs the shared suite in the page (`?only=resume` runs one part).

## What is checked

| Part | Checks |
|---|---|
| Upload | assembled file identical (size and SHA-256), progress reaches 100%, events |
| Integrity | `chunkHash` verified by the server, a corrupted chunk is rejected and retried |
| Retry | 503 once per chunk, chunk retried, `MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE` events |
| Auth | `AuthSubscriber` of `@wlindabla/http_client` on every request (401 without it) |
| Control | cancel with `signal`, pause and resume |
| Resume | from the server alone (status endpoint, empty cache, different `chunkSize`), from the local cache |
| Network | `NETWORK_OFFLINE` / `NETWORK_ONLINE` on the dispatcher; in Chromium, real offline through `bridgeNetworkEvents` |
| Chunk size | `adaptiveChunkSize` and `getMeasuredSpeed()` |
| Package | every entry point imports in ESM, the package works from CommonJS |
| Browser | the file panel used like a person: pick a file, cancel, start again |

## Notes

- `CHROMIUM_PATH=/path/to/chrome npm run test:browser` uses an already installed Chromium.
- `PORT=3200 npm run server` changes the API port (the page and the scripts follow the port they are served from or `--api`).
- Several uploads at the same time share one dispatcher: events do not say which uploader sent them, so filter
  on `totalBytes` or the file name in your listeners (see `test-project-react/src/useFileUpload.ts`).

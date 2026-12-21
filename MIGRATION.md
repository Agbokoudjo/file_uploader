# Migrating from 2.x to 3.0.0

## 1. Dependencies
```
yarn add @wlindabla/file_uploader@^3.0.0 @wlindabla/http_client@^3.0.0 @wlindabla/event_dispatcher@^1.2.5
```
Node 20 or later (Node 18 is end of life; the global `crypto` and `File` are only available from Node 20). If you import `HttpFetchError` yourself, use `@wlindabla/http_client/exceptions` (no longer exported from `/core`).

## 2. Authentication
Do not put a static `Authorization` header in the options: it goes stale. Register `AuthSubscriber` (and `AuthRefreshSubscriber`) from http_client on the dispatcher. They apply to init, chunks and finalize.
By default one dispatcher is used for everything. To isolate HTTP subscribers (for example a `RateLimitSubscriber` that must not throttle chunks), pass a second dispatcher as 4th constructor argument of `ChunkedFileUploader` (and 2nd argument of `InitializeUploadSubscriber` / `FinalizeUploadSubscriber`).

## 3. Behaviour changes
| Topic | 2.x | 3.0.0 |
|---|---|---|
| Finalize failure | silent or generic error | `upload()` rejects with `FinalizeUploadFailureException` (`responseData`, `statusResponse`) |
| Init POST | not retried | retried through `retryMethods: ['POST']`, `initTimeout` honoured |
| `cancel()` | rejected, failure events | resolves, state `CANCELLED`, no failure event, instance reusable |
| Chunk failure | other chunks kept starting | no new chunk after the first failure |
| Progress event name | `UploadProgressEvent` | `HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS` |
| Resume | from `lastChunkIndex + 1` (chunks lost) | from `uploadedChunkIndexes` |

Progress listener, before and after:
```ts
// 2.x (only worked with the class name)
dispatcher.addListener('UploadProgressEvent', handler);
// 3.0.0
dispatcher.addListener(HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS, handler);
```
Resume entries saved by 2.x are ignored: `loadResumeData` returns `null` (start a new upload) and `resumeUpload` throws `InvalidResumeDataException`. The same happens if the file differs from the saved one (name, size or `lastModified`). Custom code that builds `ResumeData` by hand must now provide `uploadedChunkIndexes` and `lastModified`.

## 4. Options
New: `initTimeout` (45000), `finalizeTimeout` (120000). `chunkOtherData` (`Record<string, string | Blob>`) is now appended to every chunk FormData. If you already passed it, check that your server accepts those fields. Reserved names throw a `TypeError`: `chunk`, `chunkIndex`, `chunkSize`, `totalChunks`, `fileName`, `fileSize`, `fileHash`, `mediaId`.

## 5. Events
| 2.x | 3.0.0 |
|---|---|
| `DOWNLOAD_MEDIA_COMPLETE` (`"downloadMediaComplete"`) | `UPLOAD_COMPLETE` (`"uploadComplete"`) |
| `DOWNLOAD_MEDIA_FAILURE` (`"downloadMediaFailure"`) | `UPLOAD_FAILURE` (`"uploadFailure"`) |
| `MEDIA_CHUNK_UPLOAD_STATUS`, `DOWNLOAD_MEDIA_RESUME`, `MEDIA_METADATA_SAVE_SUCCESS` | removed (they were never dispatched) |

If you listen with a raw string, update it too: `"downloadMediaComplete"` becomes `"uploadComplete"`, `"downloadMediaFailure"` becomes `"uploadFailure"`.

- `INITIALIZE_UPLOAD_FAILURE` and `FINALIZE_UPLOAD_FAILURE` events: `errorData` is removed, read `responseData`. `isNetworkError` is now filled.
- `MEDIA_CHUNK_UPLOAD_FAILED` carries a `ChunkUploadFailedEvent` (same properties as before, plus `chunkIndex`).

## 5b. Custom resume cache
`getItem(key)` must resolve `null` when nothing is saved (2.x adapters rejected). Your adapter's type becomes `Promise<ResumeData | null>`. A rejection is now logged as a warning and treated as "nothing saved".

## 5c. Exceptions
`UploadCancelledException` is removed. Remove your `catch` branch for it: after `cancel()`, `upload()` resolves and `getState()` is `CANCELLED`.

## 5d. Resume cache cleanup
After a successful upload the saved progress is deleted through the optional `removeItem(key)` of your cache (key `upload_<fileName>`). Add `removeItem` to your adapter if you want that cleanup.


## 5e. Behavior changes to know about
- **Offline pause needs one line at startup in a browser:** `bridgeNetworkEvents(dispatcher)` (from `@wlindabla/file_uploader/utils`). Then uploads pause on `offline` and resume on `online`. Without it nothing changes. In Node.js, dispatch `NETWORK_OFFLINE` / `NETWORK_ONLINE` yourself.
- `pause()` only works while an upload is running (initializing or uploading). Before, calling it after the end changed the state to `PAUSED`.
- `chunkHash` is a reserved name: remove it from `chunkOtherData` if you used it.
- `UploadPausedEvent` has a new last constructor argument `reason`. Listeners are not affected.

New options (`signal`, `chunkHash`, `adaptiveChunkSize`, `endpoints.status`) change nothing unless you use them: see the [advanced features](./docs/advanced-features.md).

## 6. Packaging
ESM entry is `dist/esm/index.mjs`. If you deep-import `dist/esm/*.js`, switch to `.mjs`. `p-limit` is gone; `createLimiter` is exported instead.

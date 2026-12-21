# Troubleshooting

## Handling errors

`upload()` rejects when the upload fails. The type of the error tells you where it failed:

```typescript
import {
  InitializeUploadFailureException,
  FileUploadChunkError,
  FinalizeUploadFailureException
} from '@wlindabla/file_uploader/exceptions';
import { HttpFetchError } from '@wlindabla/http_client/exceptions';

try {
  await uploader.withFile(file).withEndpoints(endpoints).upload();
} catch (error) {
  if (error instanceof InitializeUploadFailureException) {
    // The server refused or did not understand the init request
    console.error('Init failed', error.message);
  } else if (error instanceof FileUploadChunkError) {
    // A chunk failed after all its attempts. Saved progress allows a resume.
    console.error(`Chunk ${error.chunkIndex} failed`, error.underlyingError.message);
  } else if (error instanceof FinalizeUploadFailureException) {
    // The server answered 4xx or 5xx to finalize
    console.error(`Finalize failed: HTTP ${error.statusResponse}`, error.responseData);
  } else if (error instanceof HttpFetchError) {
    // Network error or timeout on init or finalize
    console.error('Network error', error.message);
  } else {
    throw error;
  }
}
```

After `cancel()`, `upload()` does **not** reject: check `uploader.getState() === 'cancelled'`.

Events give the same information without a `try/catch`, which is useful for a user interface:

| Event | Fired when |
|-------|-----------|
| `INITIALIZE_UPLOAD_FAILURE` | Init failed (network, HTTP error or invalid answer) |
| `MEDIA_CHUNK_UPLOAD_FAILED` | A chunk attempt failed with a network error or timeout |
| `MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE` | The server answered a chunk with 4xx or 5xx |
| `MEDIA_CHUNK_UPLOAD_MAXRETRY_EXPIRE` | A chunk used all its attempts |
| `FINALIZE_UPLOAD_FAILURE` | Finalize failed |
| `UPLOAD_FAILURE` | The upload failed (any step) |

The details of each event are in [Events](./events.md).

## Common problems

### `MediaId has not been set. This likely means the InitializeUploadSubscriber failed...`

The subscribers are not registered on the dispatcher given to the uploader, so nobody sent the init request.

```typescript
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
```

Register them once at startup, **on the same dispatcher** you pass to `ChunkedFileUploader`.
See [Subscribers](./subscribers.md#registration).

### `This operation requires a mandatory file` or `Endpoint URL is required`

Call `.withFile(file)` and `.withEndpoints({ init, upload, finalize })` before `.upload()`.

### My progress listener never runs

Listen to `HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS` (not the class name), and add the listener
**before** calling `upload()`. Make sure you use the same dispatcher instance.

### The browser says CORS error, and the init request is `OPTIONS`

The API must answer the preflight request and allow the headers the library sends.
See [CORS](./server-guide.md#cors-browser-on-another-origin).

### The chunk request fails with 413, 400 or a connection reset

The chunk is bigger than what your server (or a proxy, or a CDN) accepts. The automatic chunk size is large.
Set a smaller `chunkSize`, for example 5 MB, and check the limits in
[Make the server accept the chunk size](./server-guide.md#make-the-server-accept-the-chunk-size).

### Every chunk fails after some time with 401

The token expired during a long upload. A static `Authorization` header in `headers` is never refreshed.
Use `AuthSubscriber` and `AuthRefreshSubscriber`: see [HTTP layer](./http-layer.md#authentication).

### The upload fails at the end with `FinalizeUploadFailureException`

All chunks were uploaded but the server refused to assemble the file. Read `error.statusResponse` and
`error.responseData`. Typical causes: a missing chunk on the server side, a size check that fails, a timeout
(`finalizeTimeout`, 120 s by default) for a very large file. Finalize is never retried automatically.


### The upload pauses by itself and does not restart
It paused because `NETWORK_OFFLINE` was dispatched (with `bridgeNetworkEvents`, the browser fired `offline`). It resumes on `NETWORK_ONLINE`. If your network status is wrong (a captive portal, a VPN
that reports offline), set `pauseWhenOffline: false` or stop the bridge. See [advanced features](./advanced-features.md#pause-when-the-network-is-lost).

### `Could not read the upload status from the server` warning
The `status` endpoint failed or answered something else than `{ "uploadedChunkIndexes": [...], "chunkSize": ... }`.
The upload goes on with local data. See the [server guide](./server-guide.md#4-status-optional).

### The server answers 422 on every chunk with `chunkHash` enabled
The server must hash the **raw bytes of the chunk** with SHA-256 and compare lowercase hex. Check that nothing (a proxy, a
body parser) rewrites the multipart body.

### `InvalidResumeDataException` when resuming

The saved progress does not belong to this file (name, size or last modification date differ), or it was saved by
version 2.x. Start a new upload with `upload()`. `loadResumeData()` already returns `null` in these cases.

### Resume does not find anything after a reload

The default adapter keeps data in memory only. Use a persistent cache and set `autoSave: true`:
see [Resume and cache](./resume-and-cache.md).

### `ReferenceError: FileReader is not defined` (Node.js)

This was a bug of the version 2.x on Node.js. Use version 3.0.0 or later, and Node.js 20 or later.

### `ReferenceError: File is not defined` (Node.js)

`File` is a global from Node.js 20. Upgrade Node.js, or `import { File } from 'node:buffer'`.

### A warning about server-side use when I create `DefaultUploadResumeCacheAdapter` in Node.js

The in-memory adapter is lost at restart, so it warns on the server once. Use your own cache for
server use: [Resume and cache](./resume-and-cache.md#example-adapters).

### My own HTTP listener or subscriber runs many times

It runs once per HTTP request, and an upload sends one init, one request per chunk and one finalize.
To act on one kind of request, test the URL: `String(event.getUrl()).endsWith('/finalize')`.

### I upgraded from 2.x and my code does not compile

See [MIGRATION.md](../MIGRATION.md).

# API Reference

Everything you can call or configure. For a guided introduction, start with [Getting started](./getting-started.md).

## Contents

- [ChunkedFileUploader](#chunkedfileuploader)
- [UploadOptions](#uploadoptions)
- [UploadEndpoints](#uploadendpoints)
- [Types](#types-reference)
- [Exceptions](#exceptions)

---

### ChunkedFileUploader

The main class. Implements `ChunkedFileUploaderInterface`.

#### Constructor

```typescript
new ChunkedFileUploader(
  uploadEventDispatcher: EventDispatcherInterface,
  uploadResumeData: UploadResumeCacheInterface,
  options: UploadOptions,
  httpDispatcher?: EventDispatcherInterface   // default: the same instance as uploadEventDispatcher
)
```

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `uploadEventDispatcher` | `EventDispatcherInterface` | ✅ | Dispatcher for upload lifecycle events. Create it once at application startup and reuse it |
| `uploadResumeData` | `UploadResumeCacheInterface` | ✅ | Cache implementation for resumable uploads |
| `options` | `UploadOptions` | ✅ | Upload configuration options |
| `httpDispatcher` | `EventDispatcherInterface` | ❌ | Dispatcher that receives the http_client events of the init, chunk and finalize requests. Defaults to `uploadEventDispatcher`, which is what you want in most applications: **one dispatcher for the whole application**. See [One Dispatcher for the Whole Application](./subscribers.md#one-dispatcher-for-the-whole-application) and [HTTP layer and authentication](./http-layer.md#http-layer-and-authentication) |

#### Methods

##### `.withFile(file: File): this`

Sets the file to upload. **Must be called before `.upload()`.**

```typescript
uploader.withFile(file);
```

| Throws | Condition |
|--------|-----------|
| `Error` | If `file` is null or undefined |
| `Error` | If `file.size === 0` (empty file) |
| `TypeError` | If value is not a `File` or `Blob` instance |

---

##### `.withEndpoints(endpoints: UploadEndpoints): this`

Sets the server endpoints. **Must be called before `.upload()`.**

```typescript
uploader.withEndpoints({
  init: 'https://api.example.com/upload/init',
  upload: 'https://api.example.com/upload/chunk',
  finalize: 'https://api.example.com/upload/finalize'
});
```

| Throws | Condition |
|--------|-----------|
| `Error` | If any endpoint is missing |

---

##### `.upload(): Promise<void>`

Starts the upload process. Internally:
1. Hashes the file (SHA-256 of first 1MB)
2. Dispatches `INITIALIZE_UPLOAD` → handled by `InitializeUploadSubscriber`
3. Splits file into chunks and uploads them with concurrency control
4. Dispatches `FINALIZE_UPLOAD` → handled by `FinalizeUploadSubscriber`

```typescript
await uploader
  .withFile(file)
  .withEndpoints(endpoints)
  .upload();
```

| Throws | Condition |
|--------|-----------|
| `Error` | If `.withFile()` was not called |
| `Error` | If `.withEndpoints()` was not called |
| `InitializeUploadFailureException` | If the server answers the init request with an error or an invalid body |
| `HttpFetchError` (from `@wlindabla/http_client/exceptions`) | If the init request fails on the network (timeout, connection) |
| `FileUploadChunkError` | If a chunk fails after all retries. No new chunk is started after the first failure |
| `FinalizeUploadFailureException` | If the finalize request is answered with HTTP 4xx/5xx (`responseData`, `statusResponse`) |

After `.cancel()`, `.upload()` **resolves** (it does not throw) and the state is `CANCELLED`.

---

##### `.pause(): void`

Pauses the upload. The current chunk finishes uploading before pausing.

```typescript
uploader.pause();
```

Dispatches: `HttpFileUploaderEvents.UPLOAD_PAUSED`

---

##### `.resume(): void`

Resumes a paused upload.

```typescript
uploader.resume();
```

Dispatches: `HttpFileUploaderEvents.UPLOAD_RESUMED`

---

##### `.cancel(): void`

Cancels the upload. In-flight chunk requests are aborted, no new chunk starts and
the finalize request is not sent.

```typescript
uploader.cancel();
```

- The pending `.upload()` promise **resolves**; it does not reject and no failure event is dispatched.
- The state becomes `CANCELLED` and `UPLOAD_CANCELLED` is dispatched.
- Saved progress (see `autoSave`) is kept, so the upload can be resumed later.
- The same instance can start a new `.upload()` or `.resumeUpload()` afterwards.

---

##### `.getMeasuredSpeed(): number | null`

Speed in bytes per second measured while sending the chunks of the last finished upload, or `null`.
Used by `adaptiveChunkSize`. See [Advanced features](./advanced-features.md).

##### `.getState(): UploadState`

Returns the current state of the upload.

```typescript
const state = uploader.getState();
// 'idle' | 'initializing' | 'uploading' | 'paused' | 'cancelled' | 'finalizing' | 'completed' | 'failed'
```

---

##### `.resumeUpload(resumeData: ResumeData): Promise<void>`

Resumes an upload from a saved state (after page refresh or network failure).

```typescript
const resumeData = await uploader.loadResumeData('my-video.mp4');

if (resumeData) {
  await uploader
    .withFile(file)
    .withEndpoints(endpoints)
    .resumeUpload(resumeData);
}
```

Only the chunks the server has not received yet are sent. Throws `InvalidResumeDataException`
if the data does not belong to the current file (name, size or `lastModified` differ) or was saved by a 2.x version.

---

##### `.loadResumeData(fileName: string): Promise<ResumeData | null>`

Loads previously saved upload progress from the cache.

```typescript
const resumeData = await uploader.loadResumeData('my-video.mp4');

if (resumeData) {
  console.log(`${resumeData.uploadedChunks} chunks already uploaded`);
}
```

Returns `null` when nothing is saved, when the saved data belongs to a different file,
or when it was saved by a 2.x version (start a new upload in those cases).
A cache that rejects is logged with `console.warn` and also gives `null`.

---

### UploadOptions

```typescript
interface UploadOptions {
  // Chunk configuration
  chunkSize?: number;          // Chunk size in bytes (auto-calculated if not set)
  adaptiveChunkSize?: boolean | { targetChunkSeconds?: number; minChunkSize?: number; maxChunkSize?: number };
  chunkHash?: boolean;         // Send the SHA-256 of every chunk as `chunkHash` (default: false)
  speedMbps?: number;          // Connection speed hint for auto chunk size calculation
  config?: ChunkSizeConfig;    // Custom chunk size thresholds

  // Retry & concurrency
  maxRetries?: number;         // Max retry attempts per chunk (default: 3)
  concurrency?: number;        // Max parallel chunk uploads (default: 3)

  // Timeouts
  timeout?: number;            // Chunk upload timeout in ms (default: 60000)
  initTimeout?: number;        // Init request timeout in ms (default: 45000)
  finalizeTimeout?: number;    // Finalize request timeout in ms (default: 120000)

  // Headers
  headers?: HeadersInit;                  // Headers for chunk upload requests
  headerInitialzingUpload?: HeadersInit;  // Headers for init request
  headerFinalezingUpload?: HeadersInit;   // Headers for finalize request

  // Metadata
  metadata?: Record<string, any>;         // Extra data sent to the init endpoint
  chunkOtherData?: Record<string, string | Blob>; // Extra fields appended to every chunk FormData

  // Resume
  autoSave?: boolean;          // Auto-save progress after each chunk (default: false)

 // Control
  signal?: AbortSignal;        // Aborting it = cancel()
  pauseWhenOffline?: boolean;  // Pause on NETWORK_OFFLINE, resume on NETWORK_ONLINE (default: true)
}
```

`chunkOtherData` names must not reuse the fields written by the library
(`chunk`, `chunkIndex`, `chunkSize`, `totalChunks`, `fileName`, `fileSize`, `fileHash`, `chunkHash`, `mediaId`):
a `TypeError` is thrown.

> Do not put an `Authorization` header in `headers`: it would never be refreshed.
> See [HTTP layer and authentication](./http-layer.md#http-layer-and-authentication).

#### Chunk Size Auto-Calculation

When `chunkSize` is not provided, the library automatically calculates the optimal
chunk size based on `fileSize` and the `config` thresholds:

```typescript
// Default thresholds (DEFAULT_CONFIG)
{
  defaultChunkSizeMB: 50,
  slowSpeedThresholdMbps: 5,
  slowSpeedChunkSizeMB: 2,
  fileSizeThresholds: [
    { maxSizeMB: 200,     chunkSizeMB: 50  },
    { maxSizeMB: 400,     chunkSizeMB: 100 },
    { maxSizeMB: 800,     chunkSizeMB: 300 },
    { maxSizeMB: 1000,    chunkSizeMB: 500 },
    { maxSizeMB: Infinity, chunkSizeMB: 700 }
  ]
}
```

---

### UploadEndpoints

```typescript
interface UploadEndpoints {
  init: string | URL;      // Upload session initialization endpoint
  upload: string | URL;    // Chunk upload endpoint
  finalize: string | URL;  // Upload finalization endpoint
  status?: string | URL;   // Optional: which chunks does the server hold?
}
```

---

## Types Reference

### `UploadState` (enum)

```typescript
enum UploadState {
  IDLE        = 'idle',
  INITIALIZING = 'initializing',
  UPLOADING   = 'uploading',
  PAUSED      = 'paused',
  CANCELLED   = 'cancelled',
  FINALIZING  = 'finalizing',
  COMPLETED   = 'completed',
  FAILED      = 'failed'
}
```

---

### `ChunkInfo`

```typescript
interface ChunkInfo {
  index: number;          // Zero-based chunk index
  start: number;          // Start byte position in file
  end: number;            // End byte position in file
  size: number;           // Chunk size in bytes
  attempt: number;        // Current attempt number
  status: UploadStatus;   // 'pending' | 'uploading' | 'success' | 'error'
}
```

---

### `UploadProgress`

```typescript
interface UploadProgress {
  uploadedChunks: number;
  totalChunks: number;
  uploadedBytes: number;
  totalBytes: number;
  percentage: number;                    // 0-100
  currentChunk: number;
  speed?: number;                        // bytes per second
  estimatedTimeRemaining?: number | null; // seconds
  elapsed: number;                       // seconds elapsed
}
```

---

### `ResumeData`

```typescript
interface ResumeData {
  fileId: string;
  fileName: string;
  fileSize: number;
  uploadedChunks: number;
  lastChunkIndex: number;
  lastBytePosition: number;
  chunkSize: number;
  concurrency: number;
  uploadedChunkIndexes: number[];   // every chunk received by the server
  lastModified: number;             // File.lastModified, used to check it is the same file
}
```

---

### `UploadResult`

```typescript
interface UploadResult {
  success: boolean;
  fileId?: string;
  totalChunks: number;
  totalBytes: number;
  duration: number;                           // seconds
  averageSpeed: number;                       // bytes per second
  finalizeUploadResponse?: FetchResponseInterface | null;
  statusResponse?: number;
}
```

---

### `ChunkError`

Shape of the payload of `MEDIA_CHUNK_UPLOAD_FAILED` (the event is a `ChunkUploadFailedEvent`).

```typescript
interface ChunkError {
  chunk: ChunkInfo;
  error: Error;
  attempt: number;
  willRetry: boolean;
}
```

---

### `InitializeUploadResponse`

Your server's init endpoint must return an object with **at least one** of these keys:

```typescript
interface InitializeUploadResponse {
  mediaId?: string | number;
  mediaIdFromServer?: string | number;
  sessionId?: string | number;
  uploadId?: string | number;
  message?: string;
  [key: string]: any; // Additional fields are allowed
}
```

---

## Exceptions

### `InitializeUploadFailureException`

Thrown when the server init request fails or returns an invalid response.

```typescript
try {
  await uploader.upload();
} catch (error) {
  if (error instanceof InitializeUploadFailureException) {
    console.log(error.message);       // Error description
    console.log(error.responseData);  // Raw server response
  }
}
```

---

### `FileUploadChunkError`

Thrown when a chunk fails after all retry attempts.

```typescript
try {
  await uploader.upload();
} catch (error) {
  if (error instanceof FileUploadChunkError) {
    console.log(error.message);          // "Failed to upload chunk X after N attempts"
    console.log(error.chunkIndex);       // Which chunk failed (0-based)
    console.log(error.attemptNumber);    // How many attempts were made
    console.log(error.willRetry);        // false (max retries exhausted)
    console.log(error.underlyingError);  // Original error
    console.log(error.chunk);            // Full ChunkInfo object
    console.log(error.toJSON());         // JSON representation
  }
}
```

---

### `ChunkUploadHttpErrorException`

Thrown internally when the server returns a 4xx/5xx response for a chunk.
You can catch it via the `MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE` event.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE,
  (event: ChunkUploadHttpErrorResponseEvent) => {
    console.log(event.statusResponse); // e.g. 413 (Payload Too Large)
    console.log(event.errorPayload);   // server error body
  }
);
```

---

### `FinalizeUploadFailureException`

Thrown by `upload()` when the finalize endpoint answers with HTTP 4xx/5xx.

```typescript
try {
  await uploader.upload();
} catch (error) {
  if (error instanceof FinalizeUploadFailureException) {
    console.log(error.statusResponse); // HTTP status
    console.log(error.responseData);   // body returned by the server
  }
}
```

---

### `InvalidResumeDataException`

Thrown by `resumeUpload()` when the saved data cannot be trusted: it was saved by a 2.x version,
or the file differs (name, size or `lastModified`).

```typescript
try {
  await uploader.resumeUpload(resumeData);
} catch (error) {
  if (error instanceof InvalidResumeDataException) {
    console.log(error.reason);
    await uploader.upload(); // start a new upload instead
  }
}
```

> There is no exception for cancellation: `.cancel()` makes `.upload()` resolve.

# Events

### Event Architecture

The library uses a **two-level event architecture**:

```
YOUR APPLICATION
└── listens to Upload Events (public)
       └── dispatched by ChunkedFileUploader
              └── which internally handles HTTP events (private)
```

You **only need to interact with Upload Events** via `HttpFileUploaderEvents.*`.
HTTP-level events are handled internally by the library's subscribers.

### All Available Events

#### Initialize Events

| Constant | Value | Dispatched When |
|----------|-------|-----------------|
| `INITIALIZE_UPLOAD` | `"initializingUpload"` | Upload session is about to start (internal) |
| `INITIALIZE_UPLOAD_STARTED` | `"initializeUploadStarted"` | Init HTTP request is sent |
| `INITIALIZE_UPLOAD_SUCCESS` | `"initializeUploadSuccess"` | Server confirmed the session |
| `INITIALIZE_UPLOAD_FAILURE` | `"initializeUploadFailure"` | Init request failed |

#### Chunk Upload Events

| Constant | Value | Dispatched When |
|----------|-------|-----------------|
| `MEDIA_CHUNK_UPLOAD_STARTED` | `"mediaChunkUploadStarted"` | A chunk is about to be uploaded |
| `MEDIA_CHUNK_UPLOAD_SUCCESS` | `"mediaChunkUploadSuccess"` | A chunk was uploaded successfully (payload: `UploadProgressEvent`, use it for a progress bar) |
| `MEDIA_CHUNK_UPLOAD_FAILED` | `"mediaChunkUploadFailed"` | A chunk attempt failed with a network error or timeout (payload: `ChunkUploadFailedEvent`). An HTTP 4xx/5xx answer dispatches `MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE` instead |
| `MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE` | `"mediaChunkUploadHttpErrorResponse"` | Server returned 4xx/5xx for a chunk |
| `MEDIA_CHUNK_UPLOAD_MAXRETRY_EXPIRE` | `"mediaChunkUploadMaxRetryExpire"` | All retry attempts exhausted |
| `MEDIA_CHUNK_UPLOAD_RESUME` | `"mediaChunkUploadResume"` | Upload resumed from saved state |

#### Upload State Events

| Constant | Value | Dispatched When |
|----------|-------|-----------------|
| `UPLOAD_PAUSED` | `"uploadPaused"` | Upload was paused |
| `UPLOAD_RESUMED` | `"uploadResumed"` | Upload was resumed after pause |
| `UPLOAD_CANCELLED` | `"uploadCancelled"` | Upload was cancelled |
| `UPLOAD_STATE_CHANGED` | `"uploadStateChanged"` | Any state transition occurs |

#### Completion Events

| Constant | Value | Dispatched When |
|----------|-------|-----------------|
| `FINALIZE_UPLOAD` | `"finalizeUpload"` | Finalize request is about to be sent (internal) |
| `FINALIZE_UPLOAD_FAILURE` | `"finalizeUploadFailure"` | Finalize request failed |
| `UPLOAD_COMPLETE` | `"uploadComplete"` | Upload fully completed |
| `UPLOAD_FAILURE` | `"uploadFailure"` | Upload failed completely (init, chunk or finalize) |

---

### Event Classes Reference

#### `UploadProgressEvent`

Dispatched on `MEDIA_CHUNK_UPLOAD_SUCCESS`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS,
  (event: UploadProgressEvent) => {
    console.log(event.percentage);             // 0-100
    console.log(event.uploadedChunks);         // number of chunks uploaded
    console.log(event.totalChunks);            // total number of chunks
    console.log(event.uploadedBytes);          // bytes uploaded so far
    console.log(event.totalBytes);             // total file size in bytes
    console.log(event.currentChunk);           // current chunk index
    console.log(event.speed);                  // bytes per second (optional)
    console.log(event.estimatedTimeRemaining); // seconds remaining (optional)
    console.log(event.elapsed);               // seconds elapsed
    console.log(event.responseData);           // raw server response data
    console.log(event.httpStatus);             // HTTP status code
  }
);
```

---

#### `UploadStateChangedEvent`

Dispatched on `UPLOAD_STATE_CHANGED`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.UPLOAD_STATE_CHANGED,
  (event: UploadStateChangedEvent) => {
    console.log(event.oldState);   // Previous UploadState
    console.log(event.newState);   // New UploadState
    console.log(event.changedAt);  // Timestamp (Date.now())
  }
);
```

---

#### `UploadMediaCompleteEvent`

Dispatched on `UPLOAD_COMPLETE`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.UPLOAD_COMPLETE,
  (event: UploadMediaCompleteEvent) => {
    console.log(event.success);                    // boolean
    console.log(event.mediaId);                    // string | number
    console.log(event.totalBytes);                 // number
    console.log(event.totalChunks);                // number
    console.log(event.operationDuration);          // seconds
    console.log(event.averageSpeed);               // bytes/second
    console.log(event.finalizeUploadHttpResponse); // server response
  }
);
```

---

#### `UploadCancelledEvent`

Dispatched on `UPLOAD_CANCELLED`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.UPLOAD_CANCELLED,
  (event: UploadCancelledEvent) => {
    console.log(event.mediaName);        // file name
    console.log(event.totalChunks);      // number
    console.log(event.uploadedBytes);    // number
    console.log(event.percentage);       // number
    console.log(event.currentChunkIndex); // number
    console.log(event.message);          // string
    console.log(event.cancelledAt);      // timestamp
  }
);
```

---

#### `UploadPausedEvent`

Dispatched on `UPLOAD_PAUSED`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.UPLOAD_PAUSED,
  (event: UploadPausedEvent) => {
    console.log(event.mediaName);     // file name
    console.log(event.totalChunks);   // number
    console.log(event.uploadedBytes); // number
    console.log(event.percentage);    // number
    console.log(event.pausedAt);      // timestamp
    console.log(event.reason);        // 'user' (pause()) or 'offline' (network lost)
  }
);
```

---

#### `UploadResumedEvent`

Dispatched on `UPLOAD_RESUMED`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.UPLOAD_RESUMED,
  (event: UploadResumedEvent) => {
    console.log(event.mediaName);     // file name
    console.log(event.totalChunks);   // number
    console.log(event.uploadedBytes); // number
    console.log(event.percentage);    // number
    console.log(event.resumedAt);     // timestamp
  }
);
```

---

#### `ChunkUploadHttpErrorResponseEvent`

Dispatched on `MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE,
  (event: ChunkUploadHttpErrorResponseEvent) => {
    console.log(event.statusResponse); // 4xx or 5xx status code
    console.log(event.errorPayload);   // server error body
    console.log(event.urlEndpoint);    // endpoint URL
    console.log(event.chunkIndex);     // which chunk failed
    console.log(event.chunkInfo);      // full ChunkInfo object
  }
);
```

---

#### `InitializeUploadStartedEvent`

Dispatched on `INITIALIZE_UPLOAD_STARTED`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.INITIALIZE_UPLOAD_STARTED,
  (event: InitializeUploadStartedEvent) => {
    console.log(event.fileName); // string
    console.log(event.fileSize); // number (bytes)
    console.log(event.fileHash); // SHA-256 hex string
  }
);
```

---

#### `InitializeUploadSuccessEvent`

Dispatched on `INITIALIZE_UPLOAD_SUCCESS`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.INITIALIZE_UPLOAD_SUCCESS,
  (event: InitializeUploadSuccessEvent) => {
    console.log(event.status);       // HTTP status code
    console.log(event.sessionId);    // server-assigned session/media ID
    console.log(event.responseData); // full server response
  }
);
```

---

#### `InitializeUploadFailureEvent`

Dispatched on `INITIALIZE_UPLOAD_FAILURE`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.INITIALIZE_UPLOAD_FAILURE,
  (event: InitializeUploadFailureEvent) => {
    console.log(event.error);          // Error instance
    console.log(event.status);         // HTTP status (optional)
    console.log(event.responseData);   // body returned by the server (optional)
    console.log(event.isNetworkError); // boolean (optional)
  }
);
```

---

#### `FinalizeUploadFailureEvent`

Dispatched on `FINALIZE_UPLOAD_FAILURE`, for a network error and for an HTTP 4xx/5xx answer.
The finalize request is sent once (no automatic retry). `upload()` then rejects with `FinalizeUploadFailureException`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.FINALIZE_UPLOAD_FAILURE,
  (event: FinalizeUploadFailureEvent) => {
    console.log(event.error);          // Error instance
    console.log(event.status);         // HTTP status (undefined for a network error)
    console.log(event.responseData);   // body returned by the server (optional)
    console.log(event.isNetworkError); // true when no HTTP answer was received
  }
);
```

---

#### `ChunkUploadFailedEvent`

Dispatched on `MEDIA_CHUNK_UPLOAD_FAILED` after each failed attempt caused by a network error or timeout.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_FAILED,
  (event: ChunkUploadFailedEvent) => {
    console.log(event.chunkIndex); // number
    console.log(event.chunk);      // ChunkInfo
    console.log(event.error);      // Error
    console.log(event.attempt);    // 1, 2, 3...
    console.log(event.willRetry);  // boolean
  }
);
```

---

#### `ResumeUploadEvent`

Dispatched on `MEDIA_CHUNK_UPLOAD_RESUME`.

```typescript
dispatcher.addListener(
  HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_RESUME,
  (event: ResumeUploadEvent) => {
    console.log(event.mediaId);         // string | number
    console.log(event.fileName);        // string
    console.log(event.uploadedChunks);  // number
    console.log(event.lastChunkIndex);  // number
    console.log(event.lastBytePosition); // number
    console.log(event.chunkSize);       // number
    console.log(event.fileSize);        // number
    console.log(event.message);         // info message
  }
);
```

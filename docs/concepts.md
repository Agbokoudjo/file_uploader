# Concepts

## How an upload works

```mermaid
sequenceDiagram
    participant App as Your application
    participant Up as ChunkedFileUploader
    participant Srv as Your server

    App->>Up: upload()
    Up->>Srv: POST init (file name, size, hash, metadata)
    Srv-->>Up: mediaId
    par chunk 0
        Up->>Srv: POST chunk 0 (multipart)
    and chunk 1
        Up->>Srv: POST chunk 1
    and chunk 2
        Up->>Srv: POST chunk 2
    end
    Srv-->>Up: 200 for each chunk
    Up->>Srv: POST finalize (mediaId, hash)
    Srv-->>Up: 200 (file assembled)
    Up-->>App: upload() resolves, UPLOAD_COMPLETE event
```

1. The file is hashed (SHA-256 of its first megabyte).
2. **Init**: the server opens an upload session and answers with an id.
3. The file is cut into chunks. Chunks are sent in parallel (`concurrency`, 3 by default). A failed chunk is retried
   with a growing delay (1 s, 2 s, 4 s...) up to `maxRetries` attempts.
4. **Finalize**: once all chunks are received, the server assembles them.

The three steps are three endpoints you write: see the [server guide](./server-guide.md).

## The two sides of the library

```
YOUR APPLICATION
   │  listens to upload events         HttpFileUploaderEvents.*      (progress, complete, failure...)
   │  plugs HTTP features (optional)   HttpClientEvents.*            (auth, logging, rate limit...)
   ▼
ONE EVENT DISPATCHER  ◄───────────────  ChunkedFileUploader + Initialize/Finalize subscribers
                                                  │
                                                  ▼
                                           FetchRequest (@wlindabla/http_client)
                                                  │
                                                  ▼
                                             your server
```

- **Upload events** tell your application what the upload is doing. See [Events](./events.md).
- **HTTP events** are fired by `@wlindabla/http_client` for every request the upload sends. You can plug
  authentication, logging or your own code into them. See [HTTP layer](./http-layer.md).

Both travel through the same dispatcher, which you create once. See
[One dispatcher for the whole application](./subscribers.md#one-dispatcher-for-the-whole-application).

## Upload states

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> INITIALIZING: upload()
    INITIALIZING --> UPLOADING
    INITIALIZING --> FAILED: init failed
    UPLOADING --> PAUSED: pause()
    PAUSED --> UPLOADING: resume()
    UPLOADING --> FINALIZING
    UPLOADING --> FAILED: a chunk failed
    UPLOADING --> CANCELLED: cancel()
    PAUSED --> CANCELLED: cancel()
    FINALIZING --> COMPLETED
    FINALIZING --> FAILED: finalize failed
```

| State | Meaning |
|-------|---------|
| `idle` | Nothing started yet |
| `initializing` | The init request is in progress |
| `uploading` | Chunks are being sent |
| `paused` | `pause()` was called: chunks in flight finish, no new chunk starts |
| `cancelled` | `cancel()` was called: requests are aborted, `upload()` resolved without error |
| `finalizing` | All chunks are uploaded, the finalize request is in progress |
| `completed` | The server assembled the file |
| `failed` | Init, a chunk (after all retries) or finalize failed. `upload()` rejected |

Follow the changes with the `UPLOAD_STATE_CHANGED` event.

## Chunks

A file of 10 MB with a chunk size of 4 MB gives three chunks: 4 MB, 4 MB and a **shorter last chunk** of 2 MB.

Chunk size: either you set `chunkSize`, or the library chooses one from the file size
(and from `speedMbps` if you give a hint). The automatic sizes are large. Choose your own size when your server
limits the body size. See [chunk size](./api.md#chunk-size-auto-calculation).

## Retries and failures

| Request | Attempts | Timeout (default) |
|---------|----------|-------------------|
| init | up to 3 (on network error or 5xx) | `initTimeout`, 45 s |
| each chunk | up to `maxRetries` (3), with growing delay | `timeout`, 60 s |
| finalize | **1** | `finalizeTimeout`, 120 s |

When a chunk fails for good, **no new chunk is started**; the chunks already in flight finish, and `upload()` rejects with
`FileUploadChunkError`. The chunks that were received are kept in the saved progress, so you can
[resume](./resume-and-cache.md).

## Pause, cancel, resume: the difference

| | What it does | `upload()` promise | Progress kept |
|---|---|---|---|
| `pause()` / `resume()` | Stops starting chunks, then continues in the same call | stays pending | in memory |
| `cancel()` | Aborts the requests and stops | **resolves** | saved if `autoSave` |
| `resumeUpload(data)` | Starts a **new call** that sends only the missing chunks | resolves at the end | uses the saved progress |

## What is saved for resume

With `autoSave: true`, after each chunk the uploader writes a `ResumeData` object into your cache, under the key
`upload_<fileName>`: the session id, the list of chunk indexes received (`uploadedChunkIndexes`), the chunk size
and the identity of the file (name, size, last modification date). When the upload completes, the entry is removed.
See [Resume and cache](./resume-and-cache.md).

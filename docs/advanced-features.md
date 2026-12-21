# Advanced Features

Five options that make uploads more robust. All are optional; the first four only change behavior when you use them
(the network events are listened to by default, but only act when something dispatches them).

## Contents

- [Cancel with an `AbortSignal`](#cancel-with-an-abortsignal)
- [Pause when the network is lost](#pause-when-the-network-is-lost)
- [Check every chunk with `chunkHash`](#check-every-chunk-with-chunkhash)
- [Resume from the server with a status endpoint](#resume-from-the-server-with-a-status-endpoint)
- [Adaptive chunk size](#adaptive-chunk-size)

## Cancel with an `AbortSignal`

Pass a signal and aborting it does exactly what `cancel()` does: in-flight requests are aborted, `upload()` resolves,
the state becomes `CANCELLED`. This lets one `AbortController` stop an upload together with your other work
(a React effect cleanup, a "Cancel all" button, a route change).

```typescript
const controller = new AbortController();

const uploader = new ChunkedFileUploader(dispatcher, cache, { signal: controller.signal });
const done = uploader.withFile(file).withEndpoints(endpoints).upload();

cancelButton.onclick = () => controller.abort();
await done; // resolves after the abort
```

- A signal that is **already aborted** cancels before anything is sent.
- The signal is only listened to while an upload runs. Aborting it later does nothing.
- Set a new signal by creating a new uploader (options are fixed at construction).

## Pause when the network is lost

The uploader reads nothing global, so it behaves the same in browsers and Node.js. It listens to two events on **your
dispatcher** (the single one created at startup):

| Event | Effect |
|-------|--------|
| `HttpFileUploaderEvents.NETWORK_OFFLINE` | The running upload pauses (`UPLOAD_PAUSED` with `event.reason === 'offline'`). |
| `HttpFileUploaderEvents.NETWORK_ONLINE` | An upload paused by the network resumes (`UPLOAD_RESUMED`). |

Chunks that fail while offline wait for the network and **do not use their retries**. A pause you asked for with
`pause()` is never undone by `NETWORK_ONLINE`.

**In a browser**, call `bridgeNetworkEvents` once, right after creating the dispatcher. It turns the `online` and
`offline` events of `window` into the two events above:

```typescript
import { BrowserEventDispatcher } from '@wlindabla/event_dispatcher';
import { bridgeNetworkEvents } from '@wlindabla/file_uploader/utils';

const dispatcher = new BrowserEventDispatcher();
bridgeNetworkEvents(dispatcher); // returns a function that removes the listeners
```

**In Node.js** there is no such event, so you decide when the network is lost (a failed health check, a VPN drop...)
and tell the dispatcher:

```typescript
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { HttpFileUploaderEvents, NetworkStatusEvent } from '@wlindabla/file_uploader/events';

const dispatcher = new NodeEventDispatcher();
dispatcher.dispatch(new NetworkStatusEvent(false), HttpFileUploaderEvents.NETWORK_OFFLINE);
// ...later
dispatcher.dispatch(new NetworkStatusEvent(true), HttpFileUploaderEvents.NETWORK_ONLINE);
```

Show the state to the user:

```typescript
dispatcher.addListener(HttpFileUploaderEvents.UPLOAD_PAUSED, (event: UploadPausedEvent) => {
  banner.hidden = event.reason !== 'offline';
});
dispatcher.addListener(HttpFileUploaderEvents.UPLOAD_RESUMED, () => { banner.hidden = true; });
```

Turn it off with `pauseWhenOffline: false`: the uploader then ignores both events.

## Check every chunk with `chunkHash`

`fileHash` only covers the first megabyte of the file. With `chunkHash: true`, every chunk also carries the SHA-256
of its own bytes in a `chunkHash` form field, so the server can reject a corrupted chunk (the client then retries it).

```typescript
new ChunkedFileUploader(dispatcher, cache, { chunkSize: 5 * 1024 * 1024, chunkHash: true });
```

The default is `false`, because the whole chunk is read in memory to be hashed: use it with reasonable chunk sizes
(a few megabytes). The server side is in the [server guide](./server-guide.md#check-each-chunk-with-chunkhash).

## Resume from the server with a status endpoint

The local cache only knows what *this browser* did. With a status endpoint the **server** says which chunks it holds,
so an upload resumes even after the user changed browser or cleared their data, and the cache becomes optional.

```typescript
uploader.withFile(file).withEndpoints({
  init: '/upload/init',
  upload: '/upload/chunk',
  finalize: '/upload/finalize',
  status: '/upload/status'          // new, optional
});

await uploader.upload(); // sends only the chunks the server is missing
```

What happens:

1. Init returns the `mediaId` (the server returns the same one for the same file while its session is alive).
2. The client calls `GET /upload/status?mediaId=...` and receives `{ "uploadedChunkIndexes": [...], "chunkSize": ... }`.
3. It switches to the server's `chunkSize` and skips the chunks the server holds. Progress starts from there.

With `resumeUpload(resumeData)` the server's answer replaces the chunk list saved locally.
If the status call fails (network, HTTP error, bad answer), the client logs a warning and uses its local data, or sends
everything: a duplicate chunk is harmless as long as your server overwrites it. A `404` means "new session".

The exact answer format and a Symfony route are in the [server guide](./server-guide.md#4-status-optional).

## Adaptive chunk size

Large default chunks are slow to retry on a bad connection, and tiny chunks waste time on a fast one.
With `adaptiveChunkSize` the library aims for chunks that take about `targetChunkSeconds` to send.

```typescript
const uploader = new ChunkedFileUploader(dispatcher, cache, {
  adaptiveChunkSize: { targetChunkSeconds: 8, minChunkSize: 1024 * 1024, maxChunkSize: 50 * 1024 * 1024 },
  speedMbps: 20 // optional hint for the first upload
});

await uploader.withFile(first).withEndpoints(endpoints).upload();
uploader.getMeasuredSpeed(); // bytes per second measured during that upload
await uploader.withFile(second).withEndpoints(endpoints).upload(); // chunk size adapted to that speed
```

Rules:

- An explicit `chunkSize` always wins.
- The size is chosen **once per upload**, because the server expects a fixed size for one upload (chunk `i` starts at
  `i * chunkSize`). It adapts from one upload to the next of the same uploader, starting from `speedMbps`.
- With no measured speed and no `speedMbps`, the usual size tables apply.
- `adaptiveChunkSize: true` uses the defaults: 10 seconds, between 1 MB and 100 MB.
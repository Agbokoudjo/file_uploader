# @wlindabla/file_uploader

> Chunked, resumable file uploads for the browser and Node.js, built on events.

Upload a large file in small pieces, in parallel, with retries, progress, pause, cancel and resume.
Your application reacts to every step through an event system inspired by Symfony, and every request
goes through [`@wlindabla/http_client`](https://github.com/Agbokoudjo/http-client), so authentication, logging and rate
limiting plug in without changing the uploader.

## Features

- 🚀 **Chunked and parallel**: the file is cut into chunks, sent several at a time
- 🔄 **Resumable**: an interrupted upload continues with only the missing chunks
- 🎯 **Event-driven**: progress, state, success and failure events for every stage
- 🔌 **Pluggable HTTP layer**: token refresh, logging, rate limiting, your own listeners and subscribers
- 🌐 **Browser and Node.js**: the same code on both
- 💪 **TypeScript-first**: typed events, options and errors
- 🛰️ **Network-aware**: pauses when offline, optional server-side status, per-chunk hash, `AbortSignal`, adaptive chunk size
- 🛡️ **Robust**: retries with backoff, timeouts, clean cancellation, precise errors

## Installation

```bash
yarn add @wlindabla/file_uploader @wlindabla/http_client @wlindabla/event_dispatcher
# or: npm install @wlindabla/file_uploader @wlindabla/http_client @wlindabla/event_dispatcher
```

Requirements: Node.js 20 or later (any modern browser on the client), `@wlindabla/http_client` ^3.0.0,
`@wlindabla/event_dispatcher` ^1.2.5.

## Quick start

You need a server with **three endpoints** (init, chunk, finalize): see the
[server guide](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/server-guide.md) for the contract and a Symfony example.

```typescript
import { BrowserEventDispatcher } from '@wlindabla/event_dispatcher';
import { ChunkedFileUploader } from '@wlindabla/file_uploader/core';
import { DefaultUploadResumeCacheAdapter } from '@wlindabla/file_uploader/cache';
import { HttpFileUploaderEvents, UploadProgressEvent } from '@wlindabla/file_uploader/events';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '@wlindabla/file_uploader/subscribers';

// 1. One dispatcher for the whole application, created at startup.
//    Register the two subscribers once: without them, no upload can start.
const dispatcher = new BrowserEventDispatcher();
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));

// 2. Progress
dispatcher.addListener(
  HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS,
  (event: UploadProgressEvent) => { progressBar.value = event.percentage; }
);

// 3. Upload
const uploader = new ChunkedFileUploader(dispatcher, new DefaultUploadResumeCacheAdapter(), {
  concurrency: 3,
  autoSave: true
});

await uploader
  .withFile(file) // a File from <input type="file">
  .withEndpoints({
    init: 'https://api.example.com/upload/init',
    upload: 'https://api.example.com/upload/chunk',
    finalize: 'https://api.example.com/upload/finalize'
  })
  .upload();
```

On Node.js, use `NodeEventDispatcher` from `@wlindabla/event_dispatcher/node`.
The step-by-step guide, with the Node.js version, is in [Getting started](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/getting-started.md).

## Documentation

| | |
|---|---|
| [Getting started](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/getting-started.md) | From zero to a working upload |
| [Concepts](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/concepts.md) | How an upload works, states, chunks, retries |
| [Advanced features](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/advanced-features.md) | `signal`, offline pause, `chunkHash`, status endpoint, adaptive chunk size |
| [Recipes](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/recipes.md) | Progress bar, pause, cancel, several files, React, Node.js |
| [Server guide](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/server-guide.md) | The three endpoints, rules for a reliable server, Symfony example |
| [Resume and cache](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/resume-and-cache.md) | Resume after a reload, cache adapters (localStorage, IndexedDB, Redis, filesystem) |
| [HTTP layer](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/http-layer.md) | Authentication, http_client events, your own listeners and subscribers |
| [Subscribers](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/subscribers.md) | The two subscribers, one dispatcher for the application |
| [Events](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/events.md) | Every event and its data |
| [API reference](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/api.md) | Methods, options, types, exceptions |
| [Troubleshooting](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/troubleshooting.md) | Common errors and their causes |
| [Migration from 2.x](https://github.com/Agbokoudjo/file_uploader/blob/main/MIGRATION.md) | Breaking changes of 3.0.0 |
| [Changelog](https://github.com/Agbokoudjo/file_uploader/blob/main/CHANGELOG.md) | What changed in each version |

## What's new in 3.0.0

Version 3.0.0 is built on `@wlindabla/http_client` 3 and contains breaking changes:
read the [migration guide](https://github.com/Agbokoudjo/file_uploader/blob/main/MIGRATION.md).

- **All requests go through `FetchRequest`**: http_client events and subscribers apply to init, chunks and finalize
- **Token refresh** with `AuthSubscriber` and `AuthRefreshSubscriber`
- **Reliable `cancel()`**: in-flight requests are aborted, `upload()` resolves, the instance can be reused
- **Exact resume**: only the missing chunks are sent, the file identity is checked, saved progress is removed after success
- **`finalizeTimeout`** and typed errors (`FinalizeUploadFailureException`, `InvalidResumeDataException`)
- **Typed events** (`ChunkUploadFailedEvent`, `isNetworkError`, `responseData`) and clearer names (`UPLOAD_COMPLETE`, `UPLOAD_FAILURE`)
- **`chunkOtherData`** is really sent with every chunk
- **Works on Node.js**: the file hash no longer needs `FileReader`
- **Advanced features** ([guide](https://github.com/Agbokoudjo/file_uploader/blob/main/docs/advanced-features.md)):
  `signal`, automatic pause when offline, `chunkHash`, optional `status` endpoint (resume without a local cache),
  `adaptiveChunkSize`
- Silent by default, `p-limit` removed

## Contributing

See [CONTRIBUTING.md](https://github.com/Agbokoudjo/file_uploader/blob/main/CONTRIBUTING.md).

## License

MIT © [AGBOKOUDJO Franck, INTERNATIONALES WEB APPS & SERVICES](https://github.com/Agbokoudjo)

## Support

- 🐛 Issues: [GitHub Issues](https://github.com/Agbokoudjo/file_uploader/issues)
- 📧 Email: [internationaleswebservices@gmail.com](mailto:internationaleswebservices@gmail.com)
- 💼 LinkedIn: [INTERNATIONALES WEB APPS & SERVICES](https://www.linkedin.com/in/internationales-web-apps-services-120520193/)

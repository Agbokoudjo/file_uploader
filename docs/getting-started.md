# Getting Started

This guide takes you from zero to a working upload in about ten minutes.
It uses the browser first, then shows the Node.js differences.

## 1. What you need

**A server with three endpoints** (init, chunk, finalize). The library sends the file in pieces to those endpoints.
You can start with the [contract](./server-guide.md#the-contract-at-a-glance) and a ready-made
[Symfony example](./server-guide.md#symfony-example).

**The packages:**

```bash
yarn add @wlindabla/file_uploader @wlindabla/http_client @wlindabla/event_dispatcher
```

Node.js 20 or later is required for server-side use, and any modern browser for client-side use.

## 2. Create the dispatcher once

The library communicates through an event dispatcher. Create **one instance when your application starts**
and import it wherever you need it.

```typescript
// dispatcher.ts
import { BrowserEventDispatcher } from '@wlindabla/event_dispatcher';

export const dispatcher = new BrowserEventDispatcher();
```

On Node.js, use `NodeEventDispatcher` instead (`import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node'`).
Why one instance, and what it carries: see [One dispatcher for the whole application](./subscribers.md#one-dispatcher-for-the-whole-application).

## 3. Register the two subscribers

The subscribers send the init and finalize requests. **Without them, an upload cannot start.**
Do this once, at startup.

```typescript
// bootstrap.ts
import {
  InitializeUploadSubscriber,
  FinalizeUploadSubscriber
} from '@wlindabla/file_uploader/subscribers';
import { dispatcher } from './dispatcher';

dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
```

## 4. Choose where progress is saved

The uploader saves its progress so that an interrupted upload can resume (see [Resume and cache](./resume-and-cache.md)).
It needs a small storage object. For a first try, use the in-memory adapter that ships with the library:

```typescript
import { DefaultUploadResumeCacheAdapter } from '@wlindabla/file_uploader/cache';

const cache = new DefaultUploadResumeCacheAdapter(); // lost when the page reloads
```

For resume after a page reload, use a persistent cache: [localStorage, IndexedDB, Redis, filesystem examples](./resume-and-cache.md#example-adapters).

## 5. Upload a file

```typescript
import { ChunkedFileUploader } from '@wlindabla/file_uploader/core';
import { HttpFileUploaderEvents, UploadProgressEvent } from '@wlindabla/file_uploader/events';
import { dispatcher } from './dispatcher';

// Progress bar: dispatched each time a chunk is uploaded
dispatcher.addListener(
  HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS,
  (event: UploadProgressEvent) => {
    progressBar.value = event.percentage; // 0 to 100
  }
);

const uploader = new ChunkedFileUploader(dispatcher, cache, {
  concurrency: 3,   // chunks sent in parallel
  maxRetries: 3,    // attempts per chunk
  autoSave: true    // save progress after every chunk, to allow resume
});

try {
  await uploader
    .withFile(file) // a File from <input type="file">
    .withEndpoints({
      init: 'https://api.example.com/upload/init',
      upload: 'https://api.example.com/upload/chunk',
      finalize: 'https://api.example.com/upload/finalize'
    })
    .upload();

  console.log('Uploaded.', uploader.getState()); // 'completed'
} catch (error) {
  console.error('Upload failed', error);
}
```

`upload()` resolves when the file is assembled on the server. It rejects if the upload fails;
see [Error handling](./troubleshooting.md#handling-errors).
After `uploader.cancel()`, it also resolves, and `getState()` returns `'cancelled'`.

### Know when it is finished

```typescript
import { UploadMediaCompleteEvent } from '@wlindabla/file_uploader/events';

dispatcher.addListener(
  HttpFileUploaderEvents.UPLOAD_COMPLETE,
  (event: UploadMediaCompleteEvent) => {
    console.log(event.mediaId, event.totalBytes, event.averageSpeed);
  }
);
```

### A complete HTML page

```html
<input type="file" id="file">
<progress id="bar" max="100" value="0"></progress>
<button id="cancel">Cancel</button>

<script type="module">
  import { dispatcher } from './dispatcher.js';
  import './bootstrap.js';
  // ... code of step 5 ...

  document.querySelector('#file').addEventListener('change', (e) => {
    startUpload(e.target.files[0]);
  });
  document.querySelector('#cancel').addEventListener('click', () => uploader.cancel());
</script>
```

## 6. On Node.js

Differences from the browser:
- use `NodeEventDispatcher`;
- build a `File` from a path with `fs.openAsBlob` (Node.js 20+), which reads the file by pieces and not all at once;
- the in-memory adapter prints a warning on the server because it is lost on restart. Use your own cache
  (a few lines with a `Map`, or Redis or the filesystem: see [Resume and cache](./resume-and-cache.md)).

```typescript
import { openAsBlob } from 'node:fs';
import { basename } from 'node:path';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '@wlindabla/file_uploader/core';
import {
  InitializeUploadSubscriber,
  FinalizeUploadSubscriber
} from '@wlindabla/file_uploader/subscribers';
import type { ResumeData } from '@wlindabla/file_uploader/types';

const dispatcher = new NodeEventDispatcher();
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));

const store = new Map<string, ResumeData>();
const cache = {
  getItem: async (key: string) => store.get(key) ?? null,
  setItem: async (key: string, data: ResumeData) => { store.set(key, data); },
  removeItem: async (key: string) => { store.delete(key); }
};

const path = '/data/videos/holiday.mp4';
const file = new File([await openAsBlob(path)], basename(path));

await new ChunkedFileUploader(dispatcher, cache, { concurrency: 3 })
  .withFile(file)
  .withEndpoints({
    init: 'https://api.example.com/upload/init',
    upload: 'https://api.example.com/upload/chunk',
    finalize: 'https://api.example.com/upload/finalize'
  })
  .upload();
```

## 7. Authentication

If your endpoints require a token, do not put it in `headers`: it would never be refreshed.
Register `AuthSubscriber` from `@wlindabla/http_client` instead.
See [HTTP layer and authentication](./http-layer.md#authentication).

## Where to go next

| I want to... | Read |
|---|---|
| understand what happens during an upload | [Concepts](./concepts.md) |
| show a progress bar, pause, cancel, upload several files | [Recipes](./recipes.md) |
| resume an interrupted upload | [Resume and cache](./resume-and-cache.md) |
| write the server side | [Server guide](./server-guide.md) |
| add logging, rate limiting, token refresh | [HTTP layer](./http-layer.md) |
| see every option and method | [API reference](./api.md) |
| react to events | [Events](./events.md) |
| fix an error | [Troubleshooting](./troubleshooting.md) |

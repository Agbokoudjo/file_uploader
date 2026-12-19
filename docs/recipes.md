# Recipes

Short, copy-and-paste solutions. Each one assumes the setup of [Getting started](./getting-started.md):
a `dispatcher` created once, the two subscribers registered, and a `cache`.

## Show a progress bar

`MEDIA_CHUNK_UPLOAD_SUCCESS` is dispatched each time a chunk is received by the server.

```typescript
import { HttpFileUploaderEvents, UploadProgressEvent } from '@wlindabla/file_uploader/events';

dispatcher.addListener(
  HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS,
  (event: UploadProgressEvent) => {
    bar.value = event.percentage;                         // 0 to 100
    label.textContent =
      `${event.uploadedChunks}/${event.totalChunks} chunks, ` +
      `${Math.round((event.speed ?? 0) / 1024)} KB/s`;
  }
);
```

`event.estimatedTimeRemaining` (seconds) and `event.elapsed` are also available.

## Show the state of the upload

```typescript
import { UploadStateChangedEvent } from '@wlindabla/file_uploader/events';

dispatcher.addListener(
  HttpFileUploaderEvents.UPLOAD_STATE_CHANGED,
  (event: UploadStateChangedEvent) => {
    status.textContent = event.newState; // 'uploading', 'paused', 'completed'...
  }
);
```

## Pause and resume the upload

```typescript
const done = uploader.withFile(file).withEndpoints(endpoints).upload();

pauseButton.onclick = () => uploader.pause();    // chunks in flight finish, no new chunk starts
resumeButton.onclick = () => uploader.resume();  // continues

await done;
```

## Cancel the upload

```typescript
const done = uploader.withFile(file).withEndpoints(endpoints).upload();

cancelButton.onclick = () => uploader.cancel();

await done; // resolves after cancel(), it does not throw
if (uploader.getState() === 'cancelled') {
  console.log('Cancelled by the user');
}
```

The progress is kept (with `autoSave`), so the user can [resume](./resume-and-cache.md) later.

## Resume after a page reload

```typescript
const uploader = new ChunkedFileUploader(dispatcher, persistentCache, { autoSave: true });
uploader.withFile(file).withEndpoints(endpoints);

const saved = await uploader.loadResumeData(file.name); // null if there is nothing to resume

if (saved) {
  await uploader.resumeUpload(saved);  // sends only the missing chunks
} else {
  await uploader.upload();
}
```

You need a cache that survives a reload (localStorage, IndexedDB...). See
[Resume and cache](./resume-and-cache.md).

## Pass extra data to the server

```typescript
const uploader = new ChunkedFileUploader(dispatcher, cache, {
  metadata: { albumId: '5', visibility: 'private' },      // sent once, in the init request
  chunkOtherData: { csrfToken: token },                   // sent with every chunk
});
```

Names used by the library (`chunk`, `chunkIndex`, `chunkSize`, `totalChunks`, `fileName`, `fileSize`,
`fileHash`, `mediaId`) cannot be reused in `chunkOtherData`.

## Add a header to every request

```typescript
import { HttpClientEvents, FetchBeforeSendEvent } from '@wlindabla/http_client/events';

dispatcher.addListener(HttpClientEvents.BEFORE_SEND, (event: FetchBeforeSendEvent) => {
  event.mergeFetchOptions({ headers: { 'X-App-Version': '1.2.3' } });
});
```

To send an access token, prefer `AuthSubscriber`: see [HTTP layer](./http-layer.md#authentication).

## Choose the chunk size and the concurrency

```typescript
// Slow or unstable connection, or a server that limits the body size
new ChunkedFileUploader(dispatcher, cache, { chunkSize: 2 * 1024 * 1024, concurrency: 1 });

// Fast connection
new ChunkedFileUploader(dispatcher, cache, { chunkSize: 10 * 1024 * 1024, concurrency: 5 });
```

More than 5 parallel chunks is not recommended: browsers limit the connections per host, and servers may
rate-limit you.

## Upload several files

One uploader handles one file at a time. Create one uploader per file and share the dispatcher:

```typescript
async function uploadAll(files: File[]) {
  for (const file of files) {                // one after the other
    const uploader = new ChunkedFileUploader(dispatcher, cache, { autoSave: true });
    await uploader.withFile(file).withEndpoints(endpoints).upload();
  }
}
```

For several files **at the same time**, start the uploaders without `await` in the loop
(for example `Promise.all(files.map(...))`) and keep the number of simultaneous uploads low. The events of all
uploaders arrive on the same listeners: use the data carried by the event, or one listener per uploader
created from a closure, to tell them apart.

## Upload from a React component

```tsx
import { useRef, useState } from 'react';
import { ChunkedFileUploader } from '@wlindabla/file_uploader/core';
import { HttpFileUploaderEvents, UploadProgressEvent } from '@wlindabla/file_uploader/events';
import { dispatcher, cache, endpoints } from './upload-setup'; // created once, see Getting started

export function UploadButton() {
  const [percentage, setPercentage] = useState(0);
  const uploaderRef = useRef<ChunkedFileUploader | null>(null);

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const onProgress = (event: UploadProgressEvent) => setPercentage(event.percentage);
    dispatcher.addListener(HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS, onProgress);

    const uploader = new ChunkedFileUploader(dispatcher, cache, { autoSave: true });
    uploaderRef.current = uploader;

    try {
      await uploader.withFile(file).withEndpoints(endpoints).upload();
    } finally {
      dispatcher.removeListener(HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS, onProgress);
    }
  }

  return (
    <>
      <input type="file" onChange={onChange} />
      <progress max={100} value={percentage} />
      <button onClick={() => uploaderRef.current?.cancel()}>Cancel</button>
    </>
  );
}
```

Create the dispatcher, the subscribers and the cache **once**, in a module, not inside the component.
Remove the progress listener when the upload ends so it does not pile up.

## Upload a file from Node.js

```typescript
import { openAsBlob } from 'node:fs';
import { basename } from 'node:path';

const path = '/data/videos/holiday.mp4';
const file = new File([await openAsBlob(path)], basename(path)); // read by pieces, not loaded in memory

await new ChunkedFileUploader(dispatcher, cache, { concurrency: 3 })
  .withFile(file)
  .withEndpoints(endpoints)
  .upload();
```

See [Getting started, section 6](./getting-started.md#6-on-nodejs) for the full setup.

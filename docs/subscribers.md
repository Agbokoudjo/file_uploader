# Subscribers

The library ships with two built-in **EventSubscribers** that handle the critical
HTTP communication phases of the upload lifecycle:

| Subscriber | Listens To | Responsibility |
|------------|-----------|----------------|
| `InitializeUploadSubscriber` | `HttpFileUploaderEvents.INITIALIZE_UPLOAD` | Opens an upload session with the server |
| `FinalizeUploadSubscriber` | `HttpFileUploaderEvents.FINALIZE_UPLOAD` | Assembles chunks and closes the upload session |

> These subscribers follow the **Symfony EventSubscriber pattern** via
> `@wlindabla/event_dispatcher`. They must be **registered manually**
> on your event dispatcher before calling `.upload()`.

---

## ⚠️ Important — You Must Register the Subscribers

Unlike regular event listeners, subscribers are **not auto-registered**.
You are responsible for adding them to your dispatcher instance.
**If you forget to register them, `upload()` rejects with the error `MediaId has not been set. This likely means the InitializeUploadSubscriber failed...`.**

---

## One Dispatcher for the Whole Application

Create **one dispatcher instance when your application starts** and reuse it everywhere:
for every `ChunkedFileUploader`, for the two subscribers, and for your own listeners.
Do not create a new dispatcher for each upload.

```typescript
// dispatcher.ts — created once, imported everywhere

// Browser
import { BrowserEventDispatcher } from '@wlindabla/event_dispatcher';
export const dispatcher = new BrowserEventDispatcher();

// Node.js
// import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
// export const dispatcher = new NodeEventDispatcher();
```

```typescript
// bootstrap.ts — executed once at startup
import { dispatcher } from './dispatcher';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '@wlindabla/file_uploader/subscribers';

dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
// add AuthSubscriber, LoggerSubscriber, your own listeners... here as well
```

```typescript
// anywhere in the application
import { dispatcher } from './dispatcher';

const uploader = new ChunkedFileUploader(dispatcher, cache, options);
```

Why a single instance:
- the subscribers and listeners are registered once, not once per upload;
- authentication, logging and rate limiting (http_client subscribers) apply to all requests of the application;
- the whole application listens to upload events in one place.

Several uploaders can share the dispatcher. Their events arrive on the same listeners, so tell them
apart with the data carried by the event if you upload several files at once.

The same dispatcher carries two families of events: the **upload events** (`HttpFileUploaderEvents.*`) and
the **HTTP events** of the requests that the upload sends (`HttpClientEvents.*`). To keep them apart,
see [a separate dispatcher for HTTP](./http-layer.md#a-separate-dispatcher-for-http).

---

## Registration

### Browser Environment

```typescript
import {
  InitializeUploadSubscriber,
  FinalizeUploadSubscriber
} from '@wlindabla/file_uploader/subscribers';

import { BrowserEventDispatcher } from '@wlindabla/event_dispatcher';

// BrowserEventDispatcher accepts: document, window, or new EventTarget()
const dispatcher = new BrowserEventDispatcher(document);
// or: new BrowserEventDispatcher(window)
// or: new BrowserEventDispatcher(new EventTarget())

// ✅ Register both subscribers BEFORE calling .upload()
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
```

### Node.js Environment

```typescript
import {
  InitializeUploadSubscriber,
  FinalizeUploadSubscriber
} from '@wlindabla/file_uploader/subscribers';

import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';

const dispatcher = new NodeEventDispatcher();

// ✅ Register both subscribers BEFORE calling .upload()
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
```

> **Note:** Both subscribers receive the **same dispatcher instance** as their
> constructor argument. They use it internally to dispatch their own
> success/failure events back to your application.

---

For a complete, step-by-step setup, see [Getting started](./getting-started.md).

---

## InitializeUploadSubscriber

### What It Does Internally

```
INITIALIZE_UPLOAD event received
        ↓
Dispatch INITIALIZE_UPLOAD_STARTED
        ↓
POST → endpoints.init   (through FetchRequest)
        ↓
Server error, invalid body or missing session id?
   YES → INITIALIZE_UPLOAD_FAILURE + throw
        ↓
Extract sessionId from response
  (mediaId | mediaIdFromServer
   | sessionId | uploadId)
        ↓
event.setMediaId(sessionId)
        ↓
Dispatch INITIALIZE_UPLOAD_SUCCESS
```

### Events It Dispatches

| Event | When |
|-------|------|
| `INITIALIZE_UPLOAD_STARTED` | Before the HTTP request is sent |
| `INITIALIZE_UPLOAD_SUCCESS` | Server returned a valid session ID |
| `INITIALIZE_UPLOAD_FAILURE` | Network error, timeout, HTTP error or invalid response. Always dispatched, then the error is thrown |

### Retry Behavior

```
retryCount: 3
retryMethods: ['POST']   ← POST is not retried by http_client 3 unless listed
retryOnStatusCode: true  ← retries on 5xx
timeout: initTimeout     ← default 45000 ms
```

### Error Cases Handled

| Scenario | Behavior |
|----------|----------|
| HTTP 4xx/5xx from server (after retries) | Dispatch `INITIALIZE_UPLOAD_FAILURE` (with `status`, `responseData`) + throw `InitializeUploadFailureException` |
| Network error / timeout | Dispatch `INITIALIZE_UPLOAD_FAILURE` (`isNetworkError: true`) + rethrow the real error |
| Invalid response structure | Dispatch `INITIALIZE_UPLOAD_FAILURE` + throw `InitializeUploadFailureException` |
| Missing session ID in response | Dispatch `INITIALIZE_UPLOAD_FAILURE` + throw `InitializeUploadFailureException` |

In every case `upload()` rejects and the state becomes `FAILED`.

---

## FinalizeUploadSubscriber

### What It Does Internally

```
FINALIZE_UPLOAD event received
        ↓
POST → endpoints.finalize   (through FetchRequest, one attempt)
  body: { mediaId, mediaHash }
        ↓
HTTP 4xx/5xx or network error?
   YES → FINALIZE_UPLOAD_FAILURE + throw
        ↓
event.setResponse(response)
(ChunkedFileUploader reads it
 to build the UploadResult)
```

### Events It Dispatches

| Event | When |
|-------|------|
| `FINALIZE_UPLOAD_FAILURE` | HTTP error or network error during finalize. Always dispatched, then the error is thrown |

### Error Cases Handled

| Scenario | Behavior |
|----------|----------|
| HTTP 4xx/5xx | Dispatch `FINALIZE_UPLOAD_FAILURE` + throw `FinalizeUploadFailureException` |
| Network error / timeout (`finalizeTimeout`, default 120000 ms) | Dispatch `FINALIZE_UPLOAD_FAILURE` (`isNetworkError: true`) + rethrow the real error |

---

## Subscriber Priority

Both subscribers are registered with **priority 100**, which means they execute
**before** any listeners you add manually at the default priority (0).

```typescript
// This returns:
getSubscribedEvents() {
  return {
    [HttpFileUploaderEvents.INITIALIZE_UPLOAD]: {
      listener: 'onInitializeUpload',
      priority: 100  // ← Executes first
    }
  };
}
```

> If you add your own listener on `INITIALIZE_UPLOAD` or `FINALIZE_UPLOAD`,
> it will run **after** the subscriber has already handled the event,
> unless you set a priority higher than 100.

---

## Common Mistakes

### ❌ Forgetting to register subscribers

```typescript
const dispatcher = new BrowserEventDispatcher(document);

// ❌ Missing addSubscriber() calls!

const uploader = new ChunkedFileUploader(dispatcher, cache, options);
await uploader.upload();
// → upload() rejects: "MediaId has not been set" (no one handled INITIALIZE_UPLOAD)
```

### ❌ Registering subscribers AFTER calling upload()

```typescript
const dispatcher = new BrowserEventDispatcher(document);

uploader.upload(); // ← upload starts immediately

// ❌ Too late! INITIALIZE_UPLOAD was already dispatched
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
```

### ✅ Correct order

```typescript
const dispatcher = new BrowserEventDispatcher(document);

// ✅ 1. Register subscribers first
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));

// ✅ 2. Add your own listeners
dispatcher.addListener(HttpFileUploaderEvents.UPLOAD_COMPLETE, handler);

// ✅ 3. Then upload
await uploader.withFile(file).withEndpoints(endpoints).upload();
```

# HTTP Layer and Authentication

Init, chunk and finalize requests all go through `FetchRequest` from `@wlindabla/http_client`.
Each request fires the http_client events on the dispatcher you gave to `ChunkedFileUploader`
(the `httpDispatcher` argument, which is the same dispatcher by default):

| Constant | Value | When | Typical use |
|----------|-------|------|-------------|
| `HttpClientEvents.REQUEST` | `"http_client.request"` | Before the request is prepared | Rewrite the URL, answer with a mock, block a request |
| `HttpClientEvents.BEFORE_SEND` | `"http_client.before_send"` | Just before `fetch` | Add headers, authentication, idempotency key |
| `HttpClientEvents.RESPONSE` | `"http_client.response"` | A response was received | Refresh a token and replay, read headers, record metrics |
| `HttpClientEvents.ERROR` | `"http_client.error"` | The request failed | Translate or recover from an error |
| `HttpClientEvents.TERMINATE` | `"http_client.terminate"` | After the response is processed (success or error) | Timing, logging, cleanup |

`HttpClientEvents` and the event classes (`FetchBeforeSendEvent`, `FetchResponseEvent`...) are exported by
`@wlindabla/http_client/events`. Every chunk fires them too, so a listener runs once per chunk.

#### Ready-made subscribers

`@wlindabla/http_client` ships ten subscribers. None is active by default: you register the ones you need on the
dispatcher. Each one reacts to the HTTP events above, for **every** request of the upload (init, chunks, finalize).

| Subscriber | What it does | Useful for an upload when... |
|------------|--------------|------------------------------|
| `AuthSubscriber` | Adds the `Authorization` header (the token is read at every request) | your endpoints need a token |
| `AuthRefreshSubscriber` | On a 401, refreshes the token once and replays the request | the token can expire during a long upload |
| `LoggerSubscriber` | Logs one line when a request starts and one when it ends (status, duration), never headers or bodies | you want to see what the upload sends |
| `RateLimitSubscriber` | Limits the requests per time window, per host | the server limits your calls (note: chunks count) |
| `IdempotencyKeySubscriber` | Adds an `Idempotency-Key` header (same key for every retry of a request) | your server can ignore a replayed request |
| `CircuitBreakerSubscriber` | Stops calling a host after repeated failures, then tries again later | you want to fail fast when the server is down |
| `ScopingSubscriber` | Base URI and default headers, as Symfony's `ScopingHttpClient` | all your endpoints share a base URL |
| `MockResponseSubscriber` | Answers with canned responses, no network | you test your code without a server |
| `CacheSubscriber`, `DeduplicationSubscriber` | Response cache, merging identical in-flight `GET` requests | rarely useful for uploads (they only use `POST`) |

The options of each one are in the http_client documentation.

```typescript
import { LoggerSubscriber } from '@wlindabla/http_client';

dispatcher.addSubscriber(new LoggerSubscriber(console)); // any object with info() and error()
```

A subscriber that limits the rate (`RateLimitSubscriber`) also applies to chunks:
use [a separate dispatcher](#a-separate-dispatcher-for-http) if you only want it on some requests.

#### Your own listener

Add a listener on the dispatcher, at any time, for example to send an application header on every
upload request:

```typescript
import { HttpClientEvents, FetchBeforeSendEvent } from '@wlindabla/http_client/events';

dispatcher.addListener(HttpClientEvents.BEFORE_SEND, (event: FetchBeforeSendEvent) => {
  event.mergeFetchOptions({ headers: { 'X-App-Version': '1.2.3' } });
});
```

To tell the requests apart, read the URL with `event.getUrl()`:

```typescript
dispatcher.addListener(HttpClientEvents.BEFORE_SEND, (event: FetchBeforeSendEvent) => {
  if (String(event.getUrl()).endsWith('/finalize')) {
    event.mergeFetchOptions({ headers: { 'X-Step': 'finalize' } });
  }
});
```

#### Your own subscriber

A subscriber groups several listeners in a class, as in Symfony:

```typescript
import type { EventSubscriberInterface } from '@wlindabla/event_dispatcher';
import { HttpClientEvents, FetchBeforeSendEvent, TerminateEvent } from '@wlindabla/http_client/events';

class UploadAuditSubscriber implements EventSubscriberInterface {
  getSubscribedEvents() {
    return {
      [HttpClientEvents.BEFORE_SEND]: 'onBeforeSend',
      [HttpClientEvents.TERMINATE]: 'onTerminate'
    };
  }

  onBeforeSend(event: FetchBeforeSendEvent) {
    console.log('sending', String(event.getUrl()));
  }

  onTerminate(_event: TerminateEvent) {
    console.log('request finished');
  }
}

dispatcher.addSubscriber(new UploadAuditSubscriber());
```

#### A separate dispatcher for HTTP

By default one dispatcher serves the upload events and the HTTP requests. To keep the HTTP subscribers
away from the upload events (for example a `RateLimitSubscriber` that must not throttle chunks),
pass a second dispatcher as 4th argument of `ChunkedFileUploader`, and as 2nd argument of the two subscribers.
Create it once at startup too:

```typescript
// created once, like the main dispatcher
export const dispatcher = new BrowserEventDispatcher(document);
export const httpDispatcher = new BrowserEventDispatcher(new EventTarget());

httpDispatcher.addSubscriber(new AuthSubscriber({ token: () => getToken(), origins: ['https://api.example.com'] }));

dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher, httpDispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher, httpDispatcher));

const uploader = new ChunkedFileUploader(dispatcher, cache, options, httpDispatcher);
```

`AuthRefreshSubscriber` must be registered on the dispatcher that sends the request (`httpDispatcher` here),
because it replays the request through it.

#### Authentication

A static `Authorization` header in `headers` is sent unchanged for the whole upload: when the token
expires, every chunk fails. Let `AuthSubscriber` provide the token and `AuthRefreshSubscriber` renew it:

```typescript
import { AuthSubscriber, AuthRefreshSubscriber } from '@wlindabla/http_client';

dispatcher.addSubscriber(new AuthSubscriber({
  token: () => tokenStore.accessToken,          // read at every request, so a refreshed token is used at once
  origins: ['https://api.example.com']          // the token is never sent to another host
}));

dispatcher.addSubscriber(new AuthRefreshSubscriber(
  { origins: ['https://api.example.com'] },
  dispatcher,                                   // the dispatcher that sends the requests
  async () => { await tokenStore.refresh(); }   // called once, even if several chunks get a 401 together
));
```

When a request is answered `401`, the refresh runs once (chunks that fail at the same time share it) and the request is
replayed once with the new token. The upload continues without the user noticing.

A request replayed by `AuthRefreshSubscriber` is not interrupted by `.cancel()`.

---

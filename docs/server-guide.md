# Server Guide

The library sends a file to **three endpoints** that you write (plus an optional fourth, `status`). This page describes exactly what they receive,
what they must answer, and the rules that make them reliable. A complete Symfony example follows.

## The contract at a glance

| Step | Method | Body | Your answer |
|------|--------|------|-------------|
| 1. `init` | `POST` | JSON | `200/201` with a session id |
| 2. `upload` (once per chunk) | `POST` | `multipart/form-data` | `200` |
| 3. `finalize` | `POST` | JSON | `200` |
| 4. `status` (optional) | `GET` | query `mediaId` | `200` with the chunks you hold |

Any answer with a status of 400 or more is treated as a failure.

### 1. Init

Request body (`Content-Type: application/json`):

```json
{
  "fileName": "video.mp4",
  "fileSize": 1073741824,
  "fileType": "video/mp4",
  "fileHash": "a3f5b9c...",
  "metadata": { "userId": "42", "albumId": "5" }
}
```

`metadata` is whatever you passed in the `metadata` option. `fileHash` is the SHA-256 of the
**first megabyte** of the file (see [What the hash is for](#what-the-hash-is-for)).

Answer with the id of the upload session. Any one of these keys is accepted: `mediaId`, `mediaIdFromServer`,
`sessionId`, `uploadId`.

```json
{ "mediaId": "5f2c9a0e7b1d4c3a8e6f1b2d3c4a5e6f" }
```

The id is returned to your code as `mediaId` in events, and is sent back with every chunk.

### 2. Chunk upload

One request per chunk, `multipart/form-data`:

| Field | Type | Description |
|-------|------|-------------|
| `chunk` | file | The binary data of this chunk |
| `chunkIndex` | string | Zero-based index of the chunk |
| `chunkSize` | string | Size of this chunk, in bytes |
| `totalChunks` | string | Number of chunks of the file |
| `fileName` | string | Original file name |
| `fileSize` | string | Total size of the file, in bytes |
| `fileHash` | string | Same hash as in init |
| `chunkHash` | string | SHA-256 (hex) of this chunk. Only sent when the `chunkHash` option is `true` |
| `mediaId` | string | The session id returned by init |
| *your own fields* | string or file | Everything you passed in the `chunkOtherData` option |

Any JSON body is accepted as an answer (the library does not read it), for example:

```json
{ "chunkIndex": 5, "received": true }
```

### 3. Finalize

Request body (`Content-Type: application/json`):

```json
{ "mediaId": "5f2c9a0e7b1d4c3a8e6f1b2d3c4a5e6f", "mediaHash": "a3f5b9c..." }
```

Assemble the chunks and answer. The response is available to your code in the `UPLOAD_COMPLETE` event:
`event.finalizeUploadHttpResponse.data` holds the JSON you answered, so this is the place to return the URL of the file.

```json
{ "success": true, "fileUrl": "https://cdn.example.com/videos/video.mp4" }
```

Finalize is sent **once** (no automatic retry) because replaying it could assemble the file twice.
A status of 400 or more makes `upload()` reject with a `FinalizeUploadFailureException`.

### 4. Status (optional)

If you pass `endpoints.status`, the client asks the server which chunks it holds, right after init and before
sending anything. It is a `GET` with the session id in the query string:

```
GET /upload/status?mediaId=3f9c1b2e...
```

Answer `200` with JSON:

```json
{ "uploadedChunkIndexes": [0, 1, 2, 5], "chunkSize": 5242880 }
```

| Field | Description |
|-------|-------------|
| `uploadedChunkIndexes` | Indexes of the chunks the server stores. Indexes that do not exist for the file are ignored. |
| `chunkSize` | The chunk size used for these chunks. **Required** for them to be reused: chunk `i` covers the bytes `i * chunkSize` to `(i + 1) * chunkSize`. The client switches to this size. |

Answer `404` when the session is unknown: the client then sends everything. Any other failure (or an answer that is
not like the one above) is logged as a warning and the client falls back to its local data, or to a full upload.

For this to resume **without any cache**, init must give the same `mediaId` back for the same file (match on user,
`fileName`, `fileSize` and `fileHash`) while the earlier session is still alive. Otherwise a new session is created
and has nothing to report.

## Rules for a reliable server

1. **Chunks arrive in any order.** With a concurrency of 3, chunk 4 can arrive before chunk 3.
   Store each chunk under its index and assemble in order at finalize time.
2. **The same chunk may arrive twice.** After a network error or a retry, the server can receive an index it already has.
   Overwrite it and answer `200`.
3. **Init can be received twice.** The library retries init on a 5xx answer. A duplicate session is harmless if you
   clean up abandoned sessions.
4. **Check at finalize** that all `totalChunks` chunks exist, and that the total size equals `fileSize`.
   Answer `409` or `422` otherwise. The client will report `FinalizeUploadFailureException`.
5. **Never trust `fileName`.** Do not use it as a path. Generate your own file name and keep the original only as data.
6. **Validate `mediaId`** before building a path from it, so that nobody can write outside your upload directory.
7. **Authenticate every endpoint**, and check that the session belongs to the authenticated user.
8. **Limit what you accept:** file size, file types, and a quota per user.
9. **Clean up abandoned sessions** (a scheduled command that deletes sessions older than a day, for example).
   An interrupted upload leaves its chunks on disk until the user resumes it.

## Make the server accept the chunk size

The default chunk size is large (from 50 MB for a small file up to 700 MB for a very large one, see
[chunk size](./api.md#chunk-size-auto-calculation)). Most servers refuse such bodies by default.
Either raise the limits or, better, choose a size your server accepts:

```typescript
new ChunkedFileUploader(dispatcher, cache, { chunkSize: 5 * 1024 * 1024 }); // 5 MB
```

The limit to raise in that case:

| Software | Setting |
|----------|---------|
| PHP | `upload_max_filesize` and `post_max_size` (both above the chunk size), `max_execution_time` |
| Nginx | `client_max_body_size` |
| Apache | `LimitRequestBody` |
| A proxy or a CDN | its own body size limit (often 100 MB) |

## CORS (browser on another origin)

When the page and the API are on different origins, the browser sends a preflight `OPTIONS` request.
The API must allow the methods and headers the library sends:

```
Access-Control-Allow-Origin: https://app.example.com
Access-Control-Allow-Methods: POST, OPTIONS
Access-Control-Allow-Headers: Content-Type, Accept, X-Requested-With, Authorization
```

Add your own headers to the list if you set some in `headers`. In Symfony,
`nelmio/cors-bundle` does this.

## Check each chunk with `chunkHash`

With `chunkHash: true` every chunk carries the SHA-256 of its bytes. Compare it before keeping the chunk and answer
`422` when it differs: the client retries that chunk.

```php
$expected = (string) $request->request->get('chunkHash');
if ($expected !== '' && !hash_equals($expected, hash_file('sha256', $chunk->getPathname()))) {
    return $this->fail('Chunk corrupted', Response::HTTP_UNPROCESSABLE_ENTITY);
}
```

## What the hash is for

`fileHash` is the SHA-256 of the **first megabyte** of the file, not of the whole file.
It identifies a file cheaply (for example to recognize an upload you already started), but it **does not prove
the file arrived intact**. If you need an integrity check, compute a hash of the assembled file on the server and
compare it with one your application sends in `metadata`.

## Symfony example

A compact, working skeleton for Symfony 6.4 or later and PHP 8.2 or later. Files are stored in `var/uploads`.
Adapt the authentication, the storage and the limits to your application.

```php
<?php
// src/Controller/ChunkedUploadController.php

namespace App\Controller;

use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[Route('/upload')]
#[IsGranted('IS_AUTHENTICATED_FULLY')]
final class ChunkedUploadController extends AbstractController
{
    private const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024; // 5 GB
    private const MAX_CHUNKS = 5000;
    private const ALLOWED_TYPES = ['video/mp4', 'image/jpeg', 'image/png', 'application/pdf'];

    public function __construct(
        #[Autowire('%kernel.project_dir%/var/uploads')]
        private readonly string $uploadDir,
    ) {
    }

    #[Route('/init', methods: ['POST'])]
    public function init(Request $request): JsonResponse
    {
        $data = json_decode($request->getContent(), true);
        if (!is_array($data)) {
            return $this->fail('Invalid JSON', Response::HTTP_BAD_REQUEST);
        }

        $size = (int) ($data['fileSize'] ?? 0);
        $type = (string) ($data['fileType'] ?? '');
        if ($size <= 0 || $size > self::MAX_FILE_SIZE) {
            return $this->fail('Invalid file size', Response::HTTP_UNPROCESSABLE_ENTITY);
        }
        if (!in_array($type, self::ALLOWED_TYPES, true)) {
            return $this->fail('File type not allowed', Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $mediaId = bin2hex(random_bytes(16)); // 32 hexadecimal characters
        $dir = $this->sessionDir($mediaId);
        mkdir($dir . '/chunks', 0700, true);
        // To resume without a cache, look for a live session of the same user with the same
        // fileName, fileSize and fileHash here and return its mediaId instead of creating a new one.

        file_put_contents($dir . '/session.json', json_encode([
            'owner' => $this->getUser()?->getUserIdentifier(),
            'originalName' => (string) ($data['fileName'] ?? ''),
            'size' => $size,
            'type' => $type,
            'createdAt' => time(),
        ], JSON_THROW_ON_ERROR));

        return new JsonResponse(['mediaId' => $mediaId], Response::HTTP_CREATED);
    }

    #[Route('/chunk', methods: ['POST'])]
    public function chunk(Request $request): JsonResponse
    {
        $session = $this->loadSession((string) $request->request->get('mediaId'));
        if ($session === null) {
            return $this->fail('Unknown upload session', Response::HTTP_NOT_FOUND);
        }

        $index = filter_var($request->request->get('chunkIndex'), FILTER_VALIDATE_INT);
        $total = filter_var($request->request->get('totalChunks'), FILTER_VALIDATE_INT);
        $chunk = $request->files->get('chunk');

        if ($index === false || $total === false || $index < 0 || $index >= $total || $total > self::MAX_CHUNKS) {
            return $this->fail('Invalid chunk index', Response::HTTP_UNPROCESSABLE_ENTITY);
        }
        if ($chunk === null || !$chunk->isValid()) {
            return $this->fail('Missing or invalid chunk', Response::HTTP_BAD_REQUEST);
        }

        // Optional integrity check (client option chunkHash: true)
        $expectedHash = (string) $request->request->get('chunkHash');
        if ($expectedHash !== '' && !hash_equals($expectedHash, hash_file('sha256', $chunk->getPathname()))) {
            return $this->fail('Chunk corrupted', Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        // Every chunk except the last one has the real chunk size: keep it for the status route.
        $declaredSize = filter_var($request->request->get('chunkSize'), FILTER_VALIDATE_INT);
        if ($index < $total - 1 && $declaredSize !== false && $declaredSize > 0 && !isset($session['meta']['chunkSize'])) {
            $session['meta']['chunkSize'] = $declaredSize;
            file_put_contents($session['dir'] . '/session.json', json_encode($session['meta'], JSON_THROW_ON_ERROR));
        }

        // Overwrites the chunk if it was already received (retry or resume): this is intended.
        $chunk->move($session['dir'] . '/chunks', sprintf('%06d.part', $index));

        return new JsonResponse(['chunkIndex' => $index, 'received' => true]);
    }

    #[Route('/status', methods: ['GET'])]
    public function status(Request $request): JsonResponse
    {
        $session = $this->loadSession((string) $request->query->get('mediaId'));
        if ($session === null) {
            return $this->fail('Unknown upload session', Response::HTTP_NOT_FOUND);
        }

        $indexes = [];
        foreach (glob($session['dir'] . '/chunks/*.part') ?: [] as $part) {
            $indexes[] = (int) basename($part, '.part');
        }
        sort($indexes);

        return new JsonResponse([
            'uploadedChunkIndexes' => $indexes,
            'chunkSize' => $session['meta']['chunkSize'] ?? null,
        ]);
    }

    #[Route('/finalize', methods: ['POST'])]
    public function finalize(Request $request): JsonResponse
    {
        $data = json_decode($request->getContent(), true);
        $session = $this->loadSession((string) ($data['mediaId'] ?? ''));
        if ($session === null) {
            return $this->fail('Unknown upload session', Response::HTTP_NOT_FOUND);
        }

        $parts = glob($session['dir'] . '/chunks/*.part') ?: [];
        sort($parts, SORT_STRING); // names are zero-padded: string order is chunk order

        $expectedSize = $session['meta']['size'];
        $received = array_sum(array_map('filesize', $parts));
        if ($received !== $expectedSize) {
            return $this->fail(sprintf('Incomplete upload: %d of %d bytes', $received, $expectedSize), Response::HTTP_CONFLICT);
        }

        // Our own name: the client's file name is never used as a path.
        $finalPath = $session['dir'] . '/file.bin';
        $out = fopen($finalPath, 'wb');
        foreach ($parts as $part) {
            $in = fopen($part, 'rb');
            stream_copy_to_stream($in, $out);
            fclose($in);
            unlink($part);
        }
        fclose($out);
        rmdir($session['dir'] . '/chunks');

        // Here: move the file to its final place and create your entity (Media, Document...).

        return new JsonResponse([
            'success' => true,
            'mediaId' => $session['id'],
            'originalName' => $session['meta']['originalName'],
        ]);
    }

    /** @return array{id: string, dir: string, meta: array<string, mixed>}|null */
    private function loadSession(string $mediaId): ?array
    {
        // Validate before using the value in a path.
        if (!preg_match('/^[a-f0-9]{32}$/', $mediaId)) {
            return null;
        }
        $dir = $this->sessionDir($mediaId);
        if (!is_file($dir . '/session.json')) {
            return null;
        }
        $meta = json_decode(file_get_contents($dir . '/session.json'), true);
        // The session must belong to the current user.
        if (!is_array($meta) || $meta['owner'] !== $this->getUser()?->getUserIdentifier()) {
            return null;
        }

        return ['id' => $mediaId, 'dir' => $dir, 'meta' => $meta];
    }

    private function sessionDir(string $mediaId): string
    {
        return $this->uploadDir . '/' . $mediaId;
    }

    private function fail(string $message, int $status): JsonResponse
    {
        return new JsonResponse(['error' => $message], $status);
    }
}
```

On the client, the access token is sent by `AuthSubscriber` (see [HTTP layer](./http-layer.md#authentication)),
or by the session cookie when the page and the API share an origin.

To delete abandoned sessions, run a console command from `cron` that removes the folders of
`var/uploads` whose `session.json` is older than 24 hours.

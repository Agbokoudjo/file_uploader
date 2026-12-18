# Changelog

## 3.0.0

Adapts the library to `@wlindabla/http_client` 3.0.0. This release contains breaking changes: see [MIGRATION.md](./MIGRATION.md).

### Breaking changes
- Requires `@wlindabla/http_client` ^3.0.0 and `@wlindabla/event_dispatcher` ^1.2.x. Node >= 18.
- Init, chunk and finalize requests now go through `FetchRequest`: http_client events and subscribers apply to them.
- `upload()` rejects with `FinalizeUploadFailureException` when finalize fails (HTTP error or network). Single attempt.
- `cancel()` no longer rejects and emits no failure event. State becomes `CANCELLED`.
- After the first failed chunk, no new chunk is started.
- The progress event is dispatched under `MEDIA_CHUNK_UPLOAD_SUCCESS` (before: the class name `UploadProgressEvent`).
- ESM build is emitted as `.mjs`; `types` points to `./dist/cjs/index.d.ts`.
- `p-limit` is no longer a dependency.
- `ResumeData` has two required fields: `uploadedChunkIndexes` and `lastModified`. Data saved by 2.x is ignored (`loadResumeData` returns `null`) and `resumeUpload` throws `InvalidResumeDataException`.
- Resume checks that the file is the same (name, size, `lastModified`).

### Added
- `finalizeTimeout` (default 120000) and `initTimeout` (default 45000) options.
- Optional 4th constructor argument `httpDispatcher` on `ChunkedFileUploader`, optional 2nd argument on the init/finalize subscribers.
- `FinalizeUploadFailureException`, `normalizeHeaders`, `sendRequest`, `createLimiter`.
- `InvalidResumeDataException`.
- `ChunkUploadFailedEvent`: typed payload of `MEDIA_CHUNK_UPLOAD_FAILED` (same properties `chunk`, `error`, `attempt`, `willRetry` as the plain object before, plus `chunkIndex`).
- `chunkOtherData` is now really appended to every chunk FormData. Protocol names (`chunk`, `chunkIndex`, `chunkSize`, `totalChunks`, `fileName`, `fileSize`, `fileHash`, `mediaId`) are reserved and throw a `TypeError`.
- `ResumeData.uploadedChunkIndexes`: resume sends exactly the missing chunks.
- `isNetworkError` and `responseData` are now filled on init/finalize failure events.
- Event aliases `UPLOAD_COMPLETE` and `UPLOAD_FAILURE`.
- `UploadState` and `DEFAULT_CONFIG` are exported at runtime (`export type *` erased them).

### Fixed
- Headers given as `Headers` instances or arrays of pairs are normalized to a plain object.
- A failing init always dispatches `INITIALIZE_UPLOAD_FAILURE` and rethrows the real error.
- Resume computed uploaded bytes from a fixed chunk size; it now uses real chunk sizes.
- `cancel()` left the instance unusable; it can now upload again.
- Library no longer writes `console.info`/`console.error` during normal operation; a missing resume entry (`NOT_FOUND`) is silent.

### Deprecated
These stay in 3.x and will be removed in 4.0.0.
- `MEDIA_CHUNK_UPLOAD_STATUS`, `DOWNLOAD_MEDIA_RESUME`, `MEDIA_METADATA_SAVE_SUCCESS`: never dispatched.

### Known limitations
- A request replayed by `AuthRefreshSubscriber` is not interrupted by `cancel()`.
/*
 * This file is part of the project by AGBOKOUDJO Franck.
 *
 * (c) AGBOKOUDJO Franck <internationaleswebservices@gmail.com>
 * Phone: +229 0167 25 18 86
 * LinkedIn: https://www.linkedin.com/in/internationales-web-apps-services-120520193/
 * Company: INTERNATIONALES WEB APPS & SERVICES
 *
 * For more information, please feel free to contact the author.
 */

import {
    EventDispatcherInterface
} from "@wlindabla/event_dispatcher";

import {
    FetchResponseInterface
} from "@wlindabla/http_client/contracts";

import { HttpFetchError } from "@wlindabla/http_client/exceptions";

import {
    ChunkInfo,
    ResumeData,
    UploadEndpoints,
    UploadOptions,
    UploadProgress,
    UploadResult,
    UploadStatusResponse,
    UploadState
} from "../types";

import { UploadResumeCacheInterface } from "../cache";
import {
    FileUtils,
    createChunkFormData,
    normalizeHeaders,
    sendRequest,
    createLimiter
} from "../utils";

import {
    ChunkUploadHttpErrorResponseEvent,
    ChunkUploadFailedEvent,
    HttpFileUploaderEvents,
    InitializingUploadEvent,
    UploadCancelledEvent,
    UploadProgressEvent,
    UploadStateChangedEvent,
    UploadChunkStartedEvent,
    UploadPausedEvent,
    UploadResumedEvent,
    ResumeUploadEvent,
    FinalizeUploadEvent,
    UploadMediaCompleteEvent
} from "../events";

import { ChunkUploadHttpErrorException, FileUploadChunkError, InvalidResumeDataException } from "../exceptions";

/**
 * ChunkedFileUploader
 *
 * A production-ready, event-driven chunked file upload engine for Browser and Node.js.
 *
 * Designed and developed by **AGBOKOUDJO Franck** at
 * **INTERNATIONALES WEB APPS & SERVICES**, this class provides a robust,
 * framework-agnostic solution for uploading large files to a remote server
 * by splitting them into smaller chunks and sending them in parallel with
 * configurable concurrency control.
 *
 * ---
 *
 * ### How It Works
 *
 * The upload process follows a strict three-phase lifecycle:
 *
 * 1. **Initialization** — A session is opened with the server via the `init` endpoint.
 *    The file is identified by its name, size, type, and a SHA-256 hash of its
 *    first megabyte. The server returns a unique `mediaId` that identifies the session.
 *
 * 2. **Chunk Upload** — The file is sliced into fixed-size chunks and uploaded
 *    concurrently. Each chunk carries its index, the total number
 *    of chunks, and the session `mediaId`. Failed chunks are retried automatically
 *    with exponential backoff up to `maxRetries` attempts.
 *
 *
 * 3. **Finalization** — Once all chunks are successfully uploaded, the `finalize`
 *    endpoint is called to instruct the server to assemble the chunks into the
 *    final file.
 *
 * ---
 *
 * ### Event-Driven Architecture
 *
 * This class follows the **Symfony EventDispatcher pattern** via
 * `@wlindabla/event_dispatcher`. Every meaningful moment in the upload
 * lifecycle emits a typed event that your application can listen to:
 *
 * ```
 * IDLE → INITIALIZING → UPLOADING → FINALIZING → COMPLETED
 *                ↓            ↓
 *             FAILED        PAUSED ↔ UPLOADING
 *                              ↓
 *                          CANCELLED
 * ```
 *
 * All event name constants are centralized in {@link HttpFileUploaderEvents}.
 *
 * ---
 *
 * ### Subscriber Registration (Required)
 *
 * Before calling `.upload()`, you **must** register the two built-in subscribers
 * on your dispatcher. They handle the HTTP communication for the init and finalize phases:
 *
 * ```typescript
 * // Browser
 * const dispatcher = new BrowserEventDispatcher(document);
 * dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
 * dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
 *
 * // Node.js
 * const dispatcher = new NodeEventDispatcher();
 * dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
 * dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
 * ```
 *
 * ---
 *
 * ### Fluent Builder API
 *
 * The class exposes a fluent API to configure the upload before starting:
 *
 * ```typescript
 * const uploader = new ChunkedFileUploader(dispatcher, cache, options);
 *
 * await uploader
 *   .withFile(file)
 *   .withEndpoints({
 *     init:     'https://api.example.com/upload/init',
 *     upload:   'https://api.example.com/upload/chunk',
 *     finalize: 'https://api.example.com/upload/finalize'
 *   })
 *   .upload();
 * ```
 *
 * ---
 *
 * ### Resumable Uploads
 *
 * When `autoSave: true` is set in options, the upload progress is persisted
 * after each successful chunk via the {@link UploadResumeCacheInterface}.
 * A failed or interrupted upload can be resumed later:
 *
 * ```typescript
 * const resumeData = await uploader.loadResumeData(file.name);
 *
 * if (resumeData) {
 *   await uploader
 *     .withFile(file)
 *     .withEndpoints(endpoints)
 *     .resumeUpload(resumeData);
 * }
 * ```
 *
 * ---
 *
 * ### Concurrency
 *
 * Multiple chunks can be uploaded simultaneously. The `concurrency` option
 * controls how many parallel uploads are active at any given time.
 * The default value is `3`, which provides a good balance between speed
 * and server/network load:
 *
 * ```typescript
 * // Upload 5 chunks in parallel
 * new ChunkedFileUploader(dispatcher, cache, { concurrency: 5 });
 * ```
 *
 * ---
 *
 * ### Pause, Resume and Cancel
 *
 * The upload can be paused, resumed, or cancelled at any time:
 *
 * ```typescript
 * uploader.pause();   // Pauses after the current chunk finishes
 * uploader.resume();  // Resumes from where it was paused
 * uploader.cancel();  // Aborts immediately via AbortController
 * ```
 *
 * ---
 *
 *
 * ### Cache
 *
 * The uploader takes any {@link UploadResumeCacheInterface}. `DefaultUploadResumeCacheAdapter`
 * (browser, localStorage) is provided; implement the interface for IndexedDB, Redis, filesystem, etc.
 * With `endpoints.status` the server itself reports the received chunks, so the cache is optional.
 *
 * ---
 *
 * @author    AGBOKOUDJO Franck <internationaleswebservices@gmail.com>
 * @company   INTERNATIONALES WEB APPS & SERVICES
 * @phone     +229 0167 25 18 86
 * @linkedin  https://www.linkedin.com/in/internationales-web-apps-services-120520193/
 * @github    https://github.com/Agbokoudjo/file_uploader
 *
 * @version   3.0.0
 * @since     1.0.0
 * @license   MIT
 *
 * @see {@link HttpFileUploaderEvents}        All event name constants
 * @see {@link UploadResumeCacheInterface}    Cache interface to implement
 * @see {@link InitializeUploadSubscriber}    Handles the init HTTP phase
 * @see {@link FinalizeUploadSubscriber}      Handles the finalize HTTP phase
 * @see {@link UploadOptions}                 Full configuration reference
 * @see {@link https://github.com/Agbokoudjo/file_uploader | GitHub Repository}
 */
export class ChunkedFileUploader {
    private _file: File |null;
    private _endpoints: UploadEndpoints|null;
  
    private isPaused: boolean;
     /** true when the pause comes from a network loss (and not from pause()) */
    private autoPaused = false;
    private startTime: number;
    private uploadedBytes: number;
    private abortController: AbortController;
    private state: UploadState;
    private totalChunks: number;
    private percentage: number;
    private uploadedChunks: number;
    private lastUploadedChunkIndex: number;  
    private uploadedChunkIndexes: Set<number>;
    /** Bytes per second measured while sending the chunks of the last finished upload. */
    private measuredSpeed: number | null = null;

    /**
      * @param  _uploadEventDispatcher: new BrowserEventDispatcher(), //or new NodeJSEventDispatcher() if you have an environment NodeJs
      * @param uploadResumeData: UploadResumeCacheInterface
      * @param options: UploadOptions
     */
   public constructor(
       private readonly _uploadEventDispatcher: EventDispatcherInterface,
       private readonly uploadResumeData: UploadResumeCacheInterface,
       private options: UploadOptions,
       private readonly _httpDispatcher: EventDispatcherInterface = _uploadEventDispatcher
   ) {
     
       this._file = null;
       this._endpoints = null;
       this.isPaused = false;
       this.startTime = 0;
       this.uploadedBytes = 0;
       this.abortController = new AbortController();
       this.state = UploadState.IDLE;
       this.totalChunks = 0;
       this.percentage = 0;
       this.uploadedChunks = 0;
       this.lastUploadedChunkIndex = -1;  
       this.uploadedChunkIndexes = new Set();
   }

    /**
     * Starts the chunked file upload process.
     * 
     * @throws {Error} If file or endpoints are not set
     * @throws {InitializeUploadFailureException} If server initialization fails
     * @throws {FileUploadChunkError} If a chunk fails after all retries
     * 
     * @example
     * ```typescript
     * const uploader = new ChunkedFileUploader(dispatcher, cache, options);
     * 
     * uploader
     *   .withFile(file)
     *   .withEndpoints({ init, upload, finalize });
     * 
     * await uploader.upload();
     * ```
     */
     public async upload(): Promise<void>{
        return this.runWithSignal(() => this.startUpload());
    }

    private async startUpload(): Promise<void>{
        this.setState(UploadState.INITIALIZING);

        const { maxRetries = 3, metadata,headerInitialzingUpload, concurrency = 3} = this.options;

        let file: File;
        try {
            file = this.file;
        } catch (error) {
           throw error;
        }
        
        // Generate file hash for integrity check
        const fileHash = await FileUtils.generateFileHash(this.file); 
        let fileId: string;
        try {
           const initializationEvent = await this._uploadEventDispatcher.dispatchAsync(
               new InitializingUploadEvent(
                   {
                       fileHash: fileHash,
                       fileName: file.name,
                       fileSize: file.size,
                       fileType: file.type,
                       metadata: metadata,
                       endpointInit: this.endPointOptions.init,
                       headers: headerInitialzingUpload,
                       timeout: this.options.initTimeout
                   }),
               HttpFileUploaderEvents.INITIALIZE_UPLOAD
           )

           fileId = initializationEvent.mediaId;
       } catch (error) {
           this.setState(UploadState.FAILED);
           throw error;
       }

        if (this.abortController.signal.aborted) return;
        // A pause() requested during the init phase must not be overwritten
        this.setState(this.isPaused ? UploadState.PAUSED : UploadState.UPLOADING);

        this.startTime = Date.now();
        this.uploadedBytes = 0;
        this.uploadedChunks = 0;
        this.lastUploadedChunkIndex = -1;
        this.uploadedChunkIndexes = new Set();

        let chunkSize = this.options.chunkSize || this.pickChunkSize(file.size);
        let alreadyUploaded: Set<number> = new Set();

        // Optional status endpoint: the server tells which chunks it already holds
        const serverStatus = await this.fetchServerStatus(fileId);
        if (serverStatus && serverStatus.chunkSize && serverStatus.uploadedChunkIndexes.length > 0) {
            chunkSize = serverStatus.chunkSize;
            alreadyUploaded = this.validIndexes(serverStatus.uploadedChunkIndexes, file.size, chunkSize);
        }

        this.totalChunks = Math.ceil(file.size / chunkSize);
        if (alreadyUploaded.size > 0) {
            this.restoreProgress(alreadyUploaded, chunkSize);
        }

        const bytesBefore = this.uploadedBytes;
        const chunkPhaseStart = Date.now();
        try {
            await this.uploadChunksWithConcurrency(
                file,
                chunkSize,
                fileId,
                fileHash,
                maxRetries,
                concurrency,
                alreadyUploaded
            );
            this.recordSpeed(bytesBefore, chunkPhaseStart);

            if (this.abortController.signal.aborted) return;

            await this.finalizeUpload(fileId, fileHash);
            
        } catch (error) {
            if (this.abortController.signal.aborted) return;
            this.handleUploadFailure(error as Error);
            throw error;
        }
    }


    public withFile(file: File): this {
        if (!file) {
            throw new Error('File is required');
        }
        if (file.size === 0) {
            throw new Error('Cannot upload empty file');
        }
        if (!(file instanceof File) || !(file instanceof Blob)) {
            throw new TypeError('Expected File or Blob instance');
        }
        this._file = file;
        return this;
    }

    public withEndpoints(endpoints: UploadEndpoints): this {
        if (!endpoints.init || !endpoints.upload || !endpoints.finalize) {
            throw new Error('All endpoints (init, upload, finalize) are required');
        }
        this._endpoints = endpoints;
        return this;
    }

    private get endPointOptions():UploadEndpoints {
        if (!this._endpoints) {
            throw new Error('Endpoint URL is required');
        }

        return this._endpoints;
    }

    private get file(): File{ 
        if (!this._file) {
            throw new Error(`
                This operation requires a mandatory file.Did you forget to upload the file?  
                Use the withFile(file: File|Blob) function of the ChunkedFileUploader ${this} class that you instantiated.
                `)
        }
        return this._file;
    }

    /**
     * Upload all chunks with concurrency control
     * 
     * @param file - File to upload
     * @param chunkSize - Size of each chunk
     * @param fileId - Server file ID
     * @param fileHash - File hash
     * @param maxRetries - Max retry attempts per chunk
     * @param concurrency - Number of concurrent uploads (default: 3)
     */
    private async uploadChunksWithConcurrency(
        file: File,
        chunkSize: number,
        fileId: string,
        fileHash: string,
        maxRetries: number,
        concurrency: number,
        skip: ReadonlySet<number> = new Set()
    ): Promise<void> {
        const limit = createLimiter(concurrency);
        const uploadPromises: Promise<void>[] = [];
        let firstError: unknown;
        let failed = false;

        for (let chunkIndex = 0; chunkIndex < this.totalChunks; chunkIndex++) {
            // Chunk already received by the server (resume)
            if (skip.has(chunkIndex)) continue;

            uploadPromises.push(limit(async () => {
                // After a failure, chunks still waiting are not started
                if (failed) return;
                try {
                    await this.processChunk(
                        file,
                        chunkIndex,
                        chunkSize,
                        fileId,
                        fileHash,
                        maxRetries
                    );
                } catch (error) {
                    if (!failed) { failed = true; firstError = error; }
                }
            }));
        }

        // Wait for the chunks already in flight, so that the saved progress is complete
        await Promise.all(uploadPromises);
        if (failed) throw firstError;
    }

    /**
     * Process a single chunk: slice, upload with retry, and save progress.
     * 
     * @param file - The file being uploaded
     * @param currentChunkIndex - Index of the current chunk (0-based)
     * @param chunkSize - Size of each chunk in bytes
     * @param fileId - Server-provided file/session ID
     * @param fileHash - SHA-256 hash of the file
     * @param maxRetries - Maximum number of retry attempts
     * @throws {FileUploadChunkError} If chunk upload fails after all retries
     */
    private async processChunk(
        file:File,
        currentChunkIndex: number,
        chunkSize:number,
        fileId: string,
        fileHash:string,
        maxRetries:number
        ): Promise<void>{
        try {
            if (this.abortController.signal.aborted) {
                this._uploadEventDispatcher.dispatch(
                    new UploadCancelledEvent(
                        file.name,
                        this.totalChunks,
                        this.uploadedBytes,
                        this.percentage,
                        currentChunkIndex,
                        'Upload cancelled by user',
                        Date.now()
                    ),
                    HttpFileUploaderEvents.UPLOAD_CANCELLED
                    )
                    
                return;
                }

            while (this.isPaused && !this.abortController.signal.aborted) {
                await this.sleep(100);
            }

            if (this.abortController.signal.aborted) return;

                // Calcule où commencer dans le fichier
            const start = currentChunkIndex * chunkSize;
                // chunkIndex=0 → start=0
                // chunkIndex=1 → start=300
                // chunkIndex=2 → start=600
                // chunkIndex=3 → start=900

                // Calcule où finir (sans depasser la fin du fichier)
                const end = Math.min(file.size, start + chunkSize);
                // chunkIndex=0 → end=min(1000, 300)=300
                // chunkIndex=1 → end=min(1000, 600)=600
                // chunkIndex=2 → end=min(1000, 900)=900
                // chunkIndex=3 → end=min(1000, 1200)=1000 ← Limité !

                // Découpe le morceau
                const chunk = file.slice(start, end);
                // chunkIndex=0 → slice(0, 300)   → 300 bytes
                // chunkIndex=1 → slice(300, 600) → 300 bytes
                // chunkIndex=2 → slice(600, 900) → 300 bytes
                // chunkIndex=3 → slice(900, 1000)→ 100 bytes ← Plus petit !
                const chunkInfo: ChunkInfo = {
                    index: currentChunkIndex,
                    start,
                    end,
                    size: chunk.size,
                    attempt: 0,
                    status: 'pending'
                };

            this._uploadEventDispatcher.dispatch(
                new UploadChunkStartedEvent(chunkInfo),
                HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_STARTED
            );
                // Upload with retry
                await this.uploadChunkWithRetry(
                    chunk,
                    chunkInfo,
                    fileId,
                    fileHash,
                    this.totalChunks,
                    maxRetries
                );

            // Auto-save progress
            if (this.options.autoSave) {
                await this.saveResumeData(fileId,chunkSize);
            }
        } catch (error) {
            throw error;
            
        }
    }

    private async uploadChunkWithRetry(
        chunk: Blob,
        chunkInfo: ChunkInfo,
        fileId: string,
        fileHash: string,
        totalChunks: number,
        maxRetries: number
    ): Promise<void> {
        let success = false;
        let lastError: Error | null = null;

         // Computed once: a retry sends the same bytes
        const chunkHash = this.options.chunkHash ? await FileUtils.sha256(chunk) : undefined;

        for (let attempt = 0; attempt < maxRetries && !success; attempt++) {
            chunkInfo.attempt = attempt + 1;
            chunkInfo.status = 'uploading';

            try {
                const response = await this.uploadChunk(chunk, chunkInfo, fileId, fileHash, totalChunks, chunkHash);
                success = true;
                chunkInfo.status = 'success';

                this.updateProgress(chunk.size, chunkInfo.index)

                this.notifyProgress(
                    this.uploadedChunks,
                    totalChunks,
                    this.file.size,
                    response
                );
                return;
            } catch (error) {
                // A cancellation is not a failure: no event, no retry
                if (this.abortController.signal.aborted) return;

                if (error instanceof ChunkUploadHttpErrorException) {
                    this._uploadEventDispatcher.dispatch(
                        new ChunkUploadHttpErrorResponseEvent(
                            error.errorPayload,
                            error.statusResponse,
                            this.endPointOptions.upload,
                            chunkInfo),
                        HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE
                        )
                }

                 // Network lost: wait for it to come back, this attempt does not count
                if (this.autoPaused) {
                    while (this.isPaused && !this.abortController.signal.aborted) {
                        await this.sleep(100);
                    }
                    if (this.abortController.signal.aborted) return;
                    attempt--;
                    continue;
                }

                lastError = error as Error;
                chunkInfo.status = 'error';

                const chunkError = new ChunkUploadFailedEvent(
                    chunkInfo,
                    lastError,
                    attempt + 1,
                    attempt < maxRetries - 1
                );

               if(error instanceof HttpFetchError){
                   this._uploadEventDispatcher.dispatch(chunkError,HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_FAILED)
               }

                if (attempt < maxRetries - 1) {
                    const delay = Math.pow(2, attempt) * 1000;
                    await this.sleep(delay);

                    if (this.abortController.signal.aborted) return;
                }
            }
        }

        if (!success) {
            const fileUploadChunkError = new FileUploadChunkError(
                `Failed to upload chunk ${chunkInfo.index} after ${maxRetries} attempts`,
                {
                    chunk: chunkInfo,
                    error: lastError!,
                    attempt: maxRetries,
                    willRetry: false
                }
            );

            this._uploadEventDispatcher.dispatch(
                fileUploadChunkError,
                HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_MAXRETRY_EXPIRE
            )
            
            throw fileUploadChunkError;
        }

    }

    private async uploadChunk(
        chunk: Blob,
        chunkInfo: ChunkInfo,
        mediaIdFromServer: string,
        fileHash: string,
        totalChunks: number,
        chunkHash?: string
    ): Promise<FetchResponseInterface> {
        const media = this.file;
        const chunkFormData = createChunkFormData(
            chunk,
            {
                chunkIndex: chunkInfo.index,
                mediaId: mediaIdFromServer,
                fileSize: media.size,
                fileName: media.name,
                fileHash: fileHash,
                chunkHash: chunkHash,
                totalChunks: totalChunks,
                metadata: this.options.chunkOtherData
            }
        );

        try {
           const response_of_server = await sendRequest(this._httpDispatcher, {
                url: this.endPointOptions.upload,
                headers: normalizeHeaders(this.options.headers),
                data: chunkFormData,
                methodSend: "POST",
                responseType: "json",
                timeout: this.options.timeout ?? 60000,
                 retryCount: 1, // retries are handled by uploadChunkWithRetry
                retryOnStatusCode: false,
                signal: this.abortController.signal
            })
            const statusResponse = response_of_server.status;
            //if the server send a response which not success with status code(>=4XX ou >=5XX)
            if (response_of_server.failed) {
                throw new ChunkUploadHttpErrorException(response_of_server.data, statusResponse)
            }

            return response_of_server;
        } catch (error) {
            throw error;
        }

    }

    /**
     * Prepares a fresh run and links `options.signal` to `cancel()` for the duration of the run.
     * An already aborted signal cancels before anything is sent.
     */
    private async runWithSignal(task: () => Promise<void>): Promise<void> {
        this.resetCancellation();
        const signal = this.options.signal;
        const onAbort = () => this.cancel();
        if (signal?.aborted) {
            this.cancel();
            return;
        }
        signal?.addEventListener('abort', onAbort, { once: true });
        const stopWatching = this.watchNetwork();
        try {
            await task();
        } finally {
            signal?.removeEventListener('abort', onAbort);
            stopWatching();
        }
    }

     /**
     * Pauses on NETWORK_OFFLINE, resumes on NETWORK_ONLINE (events of the shared dispatcher, see
     * `bridgeNetworkEvents`). Works the same in browsers and Node.js: nothing global is read here.
     * Returns the function that removes the listeners.
     */
    private watchNetwork(): () => void {
        if (this.options.pauseWhenOffline === false) {
            return () => {};
        }

        const dispatcher = this._uploadEventDispatcher;

        const onOffline = () => {
            if (this.state !== UploadState.UPLOADING || this.isPaused) return;
            this.autoPaused = true;
            this.pauseWith('offline');
        };
        const onOnline = () => {
            if (!this.autoPaused) return;
            this.resume();
        };
        dispatcher.addListener(HttpFileUploaderEvents.NETWORK_OFFLINE, onOffline);
        dispatcher.addListener(HttpFileUploaderEvents.NETWORK_ONLINE, onOnline);
        return () => {
            dispatcher.removeListener(HttpFileUploaderEvents.NETWORK_OFFLINE, onOffline);
            dispatcher.removeListener(HttpFileUploaderEvents.NETWORK_ONLINE, onOnline);
            this.autoPaused = false;
        };
    }

    /** A cancelled uploader must be usable again for the next upload. */
    private resetCancellation(): void {
        this.abortController = new AbortController();
        this.isPaused = false;
    }

    private notifyProgress(
        uploadedChunks: number,
        totalChunks: number,
        totalBytes: number,
        httpResponse: FetchResponseInterface): void {
        // Temps écoulé (minimum 0.1s pour éviter division par zéro)
        const elapsed = Math.max((Date.now() - this.startTime) / 1000, 0.1);
        const speed = this.uploadedBytes / elapsed;  // Vitesse instantanée
        const remainingBytes = totalBytes - this.uploadedBytes; // Bytes restants
        // Temps restant (null si pas assez de données)
        const estimatedTimeRemaining = uploadedChunks < 2 ? null : remainingBytes / speed;

        this.percentage = Math.round((this.uploadedBytes / totalBytes) * 100);

        const progress: UploadProgress = {
            uploadedChunks,
            totalChunks,
            uploadedBytes: this.uploadedBytes,
            totalBytes,
            percentage: this.percentage,
            currentChunk: uploadedChunks,
            speed, // bytes/seconde
            estimatedTimeRemaining, // secondes (ou null)
            elapsed // secondes écoulées
        };

        this._uploadEventDispatcher.dispatch(
            new UploadProgressEvent(
                progress,
                httpResponse.data,
                httpResponse.status
            ),
            HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS
        );
    }

    private sleep(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Save current upload progress to cache for resume capability
     * 
     * @param fileId - Server-provided file/session ID
     * @param chunkSize - Size of each chunk in bytes
     * @returns Saved resume data
     */
    private async saveResumeData(fileId: string, chunkSize: number): Promise<ResumeData> {
        const data: ResumeData = {
            fileId: fileId,
            fileName: this.file.name,
            fileSize: this.file.size,
            uploadedChunks: this.uploadedChunks,
            lastChunkIndex: this.lastUploadedChunkIndex,
            lastBytePosition: this.uploadedBytes,
            uploadedChunkIndexes: [...this.uploadedChunkIndexes],
            lastModified: this.file.lastModified,
            chunkSize: chunkSize,
            concurrency:this.options.concurrency || 3
        };

        await this.uploadResumeData.setItem(`upload_${this.file.name}`, data);
        return data;
    }

    private setState(newState: UploadState): void {
        const oldState = this.state;
        this.state = newState;

        this._uploadEventDispatcher.dispatch(
            new UploadStateChangedEvent(
                oldState,
                newState,
                Date.now()
            ),
            HttpFileUploaderEvents.UPLOAD_STATE_CHANGED
        )
            
    }

    public getState(): UploadState {
        return this.state;
    }

    private handleUploadFailure(error: Error): void {
        this.setState(UploadState.FAILED);
        this._uploadEventDispatcher.dispatch(error, HttpFileUploaderEvents.UPLOAD_FAILURE);
    }

    public cancel(): void {
        this.abortController.abort();
        this.setState(UploadState.CANCELLED);
    }

    public pause(): void {
        // Nothing to pause once the upload is over (or before it starts)
        if (this.state !== UploadState.INITIALIZING && this.state !== UploadState.UPLOADING) return;
        this.autoPaused = false;
        this.pauseWith('user');
    }

    private pauseWith(reason: 'user' | 'offline'): void {
        this.isPaused = true;
        this.setState(UploadState.PAUSED);
         this._uploadEventDispatcher.dispatch(
             new UploadPausedEvent(
                this.file.name,
                this.totalChunks,
                this.uploadedBytes,
                this.percentage,
                Date.now(),
                reason
            ),
            HttpFileUploaderEvents.UPLOAD_PAUSED
        );
    }

    public resume(): void {
        this.autoPaused = false;
        this.isPaused = false;
        this.setState(UploadState.UPLOADING);
        this._uploadEventDispatcher.dispatch(
            new UploadResumedEvent(
                this.file.name,
                this.totalChunks,
                this.uploadedBytes, 
                this.percentage),
             HttpFileUploaderEvents.UPLOAD_RESUMED,
        );
    }

    /**
    * Load previously saved resume data
    * 
    * @param fileName - Name of the file to resume
    * @returns Resume data or null if not found
    */
    async loadResumeData(fileName: string): Promise<ResumeData | null> {
        try {
            const data = await this.uploadResumeData.getItem(`upload_${fileName}`);
            // Untrusted data (other file, saved before 3.0.0) is treated as "nothing saved": start a new upload
            return data && this.getResumeDataProblem(data) === null ? data : null;
        } catch (error) {
            // A cache returns null when nothing was saved; a rejection is a real problem
            console.warn(`Could not read resume data for ${fileName}`, error);
            return null;
        }
    }

    /**
    * Resume upload from saved state
    * 
    * @param resumeData - Previously saved resume data
    * @returns Upload result
    */
    public async resumeUpload(resumeData: ResumeData): Promise<void> {
        const problem = this.getResumeDataProblem(resumeData);
        if (problem !== null) {
            throw new InvalidResumeDataException(problem);
        }
        return this.runWithSignal(() => this.continueUpload(resumeData));
    }
    
    private async continueUpload(resumeData: ResumeData): Promise<void> {
        const __message = `Resuming upload from chunk ${resumeData.lastChunkIndex + 1} ` +
            `(${resumeData.uploadedChunks} chunks already uploaded)`;

        // The server is the source of truth when a status endpoint is configured
        let chunkSize = resumeData.chunkSize;
        let uploadedIndexes = new Set<number>(resumeData.uploadedChunkIndexes);
        const serverStatus = await this.fetchServerStatus(resumeData.fileId);
        if (serverStatus) {
            if (serverStatus.chunkSize) chunkSize = serverStatus.chunkSize;
            uploadedIndexes = this.validIndexes(serverStatus.uploadedChunkIndexes, this.file.size, chunkSize);
        }

        this.totalChunks = Math.ceil(this.file.size / chunkSize);
        this.restoreProgress(uploadedIndexes, chunkSize);

        const { maxRetries = 3 } = this.options;
        const fileHash = await FileUtils.generateFileHash(this.file);

        const bytesBefore = this.uploadedBytes;
        const chunkPhaseStart = Date.now();
        try {
            this._uploadEventDispatcher.dispatch(
                new ResumeUploadEvent(resumeData,__message),
                   HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_RESUME
            )
            await this.uploadChunksWithConcurrency(
                this.file,
                chunkSize,
                resumeData.fileId,
                fileHash,
                 maxRetries,
                resumeData.concurrency,
                uploadedIndexes
            ) ;
            this.recordSpeed(bytesBefore, chunkPhaseStart);

            if (this.abortController.signal.aborted) return;

            await this.finalizeUpload(resumeData.fileId, fileHash);

        } catch (error) {
            if (this.abortController.signal.aborted) return;
            
            this.handleUploadFailure(error as Error);
            throw error;
        }
    }

    /** Chunk size when the caller gave none: adaptive if enabled and a speed is known, else the size tables. */
    private pickChunkSize(fileSize: number): number {
        const { adaptiveChunkSize, speedMbps, config } = this.options;
        if (adaptiveChunkSize) {
            const speed = this.measuredSpeed ?? (speedMbps ? speedMbps * 125000 : null); // 1 Mbps = 125 000 bytes/s
            if (speed && speed > 0) {
                return FileUtils.calculateAdaptiveChunkSize(speed, adaptiveChunkSize === true ? {} : adaptiveChunkSize);
            }
        }
        return FileUtils.calculateChunkSize(fileSize, speedMbps, config);
    }

    /** Remembers the speed of the chunk phase (bytes sent / time), ignoring chunks that were already on the server. */
    private recordSpeed(bytesBefore: number, startedAt: number): void {
        const sent = this.uploadedBytes - bytesBefore;
        const seconds = (Date.now() - startedAt) / 1000;
        // Too little data or time gives a meaningless speed
        if (sent > 0 && seconds >= 0.05) {
            this.measuredSpeed = sent / seconds;
        }
    }

    /** Speed (bytes per second) measured on the last finished upload, or null. */
    public getMeasuredSpeed(): number | null {
        return this.measuredSpeed;
    }

    /** Restores the counters from the chunks the server already holds. */
    private restoreProgress(uploadedIndexes: Set<number>, chunkSize: number): void {
        const fileSize = this.file.size;
        this.uploadedChunkIndexes = uploadedIndexes;
        this.uploadedChunks = uploadedIndexes.size;
        this.lastUploadedChunkIndex = Math.max(-1, ...uploadedIndexes);
        this.uploadedBytes = [...uploadedIndexes].reduce(
            (bytes, index) => bytes + Math.min(fileSize, (index + 1) * chunkSize) - index * chunkSize,
            0
        );

        // Calculate adjusted start time for accurate speed calculation
        const assumedSpeed = 500000; // 500 KB/s assumed
        const timeAlreadySpent = this.uploadedBytes / assumedSpeed;
        this.startTime = Date.now() - (timeAlreadySpent * 1000);
    }

    /** Keeps only the integers that are real chunk indexes for this file and chunk size. */
    private validIndexes(indexes: number[], fileSize: number, chunkSize: number): Set<number> {
        const total = Math.ceil(fileSize / chunkSize);
        return new Set(indexes.filter(i => Number.isInteger(i) && i >= 0 && i < total));
    }

    /**
     * Asks the optional `status` endpoint which chunks the server holds.
     * Returns null when there is no endpoint, when the server does not know the session (404)
     * or when the answer cannot be used: the caller then falls back to what it knows locally.
     */
    private async fetchServerStatus(mediaId: string): Promise<UploadStatusResponse | null> {
        const endpoint = this._endpoints?.status;
        if (!endpoint) return null;

        try {
           // Plain string work: no URL parsing, nothing global, relative endpoints stay relative (browser)
            const base = String(endpoint);
            const url = `${base}${base.includes('?') ? '&' : '?'}mediaId=${encodeURIComponent(mediaId)}`;
            const response = await sendRequest(this._httpDispatcher, {
                url: url.toString(),
                headers: normalizeHeaders(this.options.headers),
                methodSend: 'GET',
                responseType: 'json',
                timeout: this.options.initTimeout ?? 45000,
                retryCount: 2,
                retryOnStatusCode: false,
                signal: this.abortController.signal
            });

            if (response.status === 404) return null;

            if (response.failed) {
                throw new Error(`status endpoint answered HTTP ${response.status}`);
            }

            const data = response.data as Partial<UploadStatusResponse> | null;
            if (!data || !Array.isArray(data.uploadedChunkIndexes)) {
                throw new Error('status endpoint answer has no uploadedChunkIndexes array');
            }

            const chunkSize = Number.isInteger(data.chunkSize) && data.chunkSize! > 0 ? data.chunkSize : undefined;
            return { uploadedChunkIndexes: data.uploadedChunkIndexes, chunkSize };
        } catch (error) {
            if (this.abortController.signal.aborted) return null;
            console.warn('Could not read the upload status from the server, using local data', error);
            return null;
        }
    }

    /** Removes the saved progress of a finished upload. A cache failure never fails the upload. */
    private async clearResumeData(): Promise<void> {
        if (typeof this.uploadResumeData.removeItem !== 'function') return;

        try {
            await this.uploadResumeData.removeItem(`upload_${this.file.name}`);
        } catch (error) {
            console.warn(`Could not remove resume data for ${this.file.name}`, error);
        }
    }

    /** Returns why saved data cannot be used with the current file, or null when it can. */
    private getResumeDataProblem(data: ResumeData): string | null {
        if (!Array.isArray(data.uploadedChunkIndexes)) {
            return 'saved data has no uploadedChunkIndexes (saved before 3.0.0)';
        }

        if (!Number.isInteger(data.chunkSize) || data.chunkSize <= 0) {
            return 'invalid chunkSize';
        }

        if (data.fileName !== this.file.name
            || data.fileSize !== this.file.size
            || data.lastModified !== this.file.lastModified) {
            return 'saved data belongs to a different file (name, size or last modification date differ)';
        }
        
        return null;
    }

    private updateProgress(chunkSize: number, chunkIndex: number): void {
        this.uploadedBytes += chunkSize;
        this.uploadedChunks++;
        this.uploadedChunkIndexes.add(chunkIndex);
        this.lastUploadedChunkIndex = Math.max(this.lastUploadedChunkIndex,chunkIndex);
    }
    
    private async finalizeUpload(mediaId: string, fileHash: string): Promise<void>  {
        try {
            this.setState(UploadState.FINALIZING);
            
            const finalizeUploadEvent = await this._uploadEventDispatcher.dispatchAsync(
                new FinalizeUploadEvent(
                    this.endPointOptions.finalize,
                    mediaId,
                    fileHash,
                    this.options.headerFinalezingUpload,
                    this.options.finalizeTimeout)
               ,
                HttpFileUploaderEvents.FINALIZE_UPLOAD
            )

            const duration = (Date.now() - this.startTime) / 1000;

            const uploadResult: UploadResult = {
                success: true,
                finalizeUploadResponse: finalizeUploadEvent.hasResponse() ? finalizeUploadEvent.getResponse() : null ,
                totalChunks: this.totalChunks,
                totalBytes: this.file.size,
                duration,
                averageSpeed: this.file.size / duration,
                fileId: mediaId
            };

            this.setState(UploadState.COMPLETED);
            await this.clearResumeData();

            this._uploadEventDispatcher.dispatch(
                new UploadMediaCompleteEvent(uploadResult),HttpFileUploaderEvents.UPLOAD_COMPLETE
            )

        } catch (error) {
            throw error;
        }
    }
}
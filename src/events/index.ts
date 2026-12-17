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

/**
 * HttpFileUploaderEvents - Event Constants for File Upload Operations
 * 
 * This abstract class provides a centralized collection of event name constants
 * used throughout the file upload lifecycle. It follows the Symfony event
 * dispatcher pattern, providing a type-safe way to reference events.
 * 
 * The events are organized into five categories:
 * - **Initialize Events**: Events related to upload session initialization
 * - **Chunk Upload Events**: Events fired during individual chunk uploads
 * - **Upload State Events**: Events tracking upload state changes (pause, resume, cancel)
 * - **Completion Events**: Events fired when upload completes or fails
 * - **Metadata Events**: Events related to media metadata operations
 * 
 * @example
 * ```typescript
 * import { HttpFileUploaderEvents } from '@wlindabla/file_uploader';
 * 
 * // Listen to chunk upload success
 * dispatcher.addListener(
 *   HttpFileUploaderEvents.MEDIA_CHUNK_UPLOAD_SUCCESS,
 *   (event: ChunkUploadSuccessEvent) => {
 *     console.log('Chunk uploaded:', event.progress);
 *   }
 * );
 * 
 * // Listen to upload state changes
 * dispatcher.addListener(
 *   HttpFileUploaderEvents.UPLOAD_STATE_CHANGED,
 *   (event: UploadStateChangedEvent) => {
 *     console.log(`State changed: ${event.oldState} → ${event.newState}`);
 *   }
 * );
 * ```
 * 
 * @author AGBOKOUDJO Franck <internationaleswebservices@gmail.com>
 * @version 1.0.0
 * @since 1.0.0
 * 
 * @see {@link https://github.com/Agbokoudjo/file_uploader | GitHub Repository}
 * @see {@link EventDispatcherInterface} for event dispatcher usage
 */
export abstract class HttpFileUploaderEvents {

    static readonly INITIALIZE_UPLOAD = "initializingUpload"
    
    /** Dispatched when upload initialization starts */
    static readonly INITIALIZE_UPLOAD_STARTED = "initializeUploadStarted";

    /** Dispatched when upload initialization succeeds */
    static readonly INITIALIZE_UPLOAD_SUCCESS = "initializeUploadSuccess";

    /** Dispatched when upload initialization fails */
    static readonly INITIALIZE_UPLOAD_FAILURE = "initializeUploadFailure";

    /** Dispatched when a chunk upload starts */
    static readonly MEDIA_CHUNK_UPLOAD_STARTED = "mediaChunkUploadStarted";

    /** Dispatched each time a chunk is uploaded successfully, with an UploadProgressEvent */
    static readonly MEDIA_CHUNK_UPLOAD_SUCCESS = "mediaChunkUploadSuccess";

    /** Dispatched when a chunk upload fails */
    static readonly MEDIA_CHUNK_UPLOAD_FAILED = "mediaChunkUploadFailed";

    /** Dispatched when the server returns an HTTP error for a chunk */
    static readonly MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE = "mediaChunkUploadHttpErrorResponse";

    /** @deprecated Never dispatched. Use MEDIA_CHUNK_UPLOAD_SUCCESS to follow the progress. */
    static readonly MEDIA_CHUNK_UPLOAD_STATUS = "mediaChunkUploadStatus";

    /** Dispatched when maximum retry attempts are exceeded for a chunk */
    static readonly MEDIA_CHUNK_UPLOAD_MAXRETRY_EXPIRE = "mediaChunkUploadMaxRetryExpire";

    /** Dispatched when a chunk upload resumes */
    static readonly MEDIA_CHUNK_UPLOAD_RESUME = "mediaChunkUploadResume";

    /** Dispatched when the upload is paused */
    static readonly UPLOAD_PAUSED = "uploadPaused";

    /** Dispatched when the upload resumes after being paused */
    static readonly UPLOAD_RESUMED = "uploadResumed";

    /** Dispatched when the upload is cancelled */
    static readonly UPLOAD_CANCELLED = "uploadCancelled";

    /** Dispatched when the upload state changes */
    static readonly UPLOAD_STATE_CHANGED = "uploadStateChanged";

    /** Dispatched when the upload completes successfully. Historical name: it is an upload, not a download. */
    static readonly DOWNLOAD_MEDIA_COMPLETE = "downloadMediaComplete";

    /** Same event as DOWNLOAD_MEDIA_COMPLETE, under a clearer name */
    static readonly UPLOAD_COMPLETE = "downloadMediaComplete";

    /** Dispatched when the upload fails completely. Historical name: it is an upload, not a download. */
    static readonly DOWNLOAD_MEDIA_FAILURE = "downloadMediaFailure";

    /** Same event as DOWNLOAD_MEDIA_FAILURE, under a clearer name */
    static readonly UPLOAD_FAILURE = "downloadMediaFailure";

    /** @deprecated Never dispatched. Use MEDIA_CHUNK_UPLOAD_RESUME. */
    static readonly DOWNLOAD_MEDIA_RESUME = "downloadMediaResume";

    static readonly FINALIZE_UPLOAD = "finalizeUpload";

    static readonly FINALIZE_UPLOAD_FAILURE = "finalizeUploadFailure";

    /** @deprecated Never dispatched by this library. */
    static readonly MEDIA_METADATA_SAVE_SUCCESS = "mediaMetadataSaveSuccess";

    private constructor() {
        // This class cannot be instantiated
        throw new Error('HttpFileUploaderEvents is an abstract class and cannot be instantiated');
    }
}

export * from "./initialize"
export * from "./state";
export * from "./chunk";
export * from "./complete";
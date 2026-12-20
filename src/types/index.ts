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

import type { FetchResponseInterface } from "@wlindabla/http_client/contracts";

export interface UploadOptions {
    autoSave?: boolean,
    chunkSize?: number;
    /**
     * Send the SHA-256 of every chunk in the `chunkHash` field so the server can reject a
     * corrupted chunk. Default: false (the whole chunk is read in memory to be hashed).
     */
    chunkHash?: boolean;
    speedMbps?: number;
    /**
     * Picks the chunk size so that one chunk takes about `targetChunkSeconds` to send, from the speed
     * measured on the previous upload of the same uploader (or from `speedMbps` for the first one).
     * An explicit `chunkSize` always wins. The size is chosen once per upload (the server expects
     * a fixed size for a given upload), so it adapts from one upload to the next.
     */
    adaptiveChunkSize?: boolean | AdaptiveChunkSizeOptions;
    config?: ChunkSizeConfig;
    headers?: HeadersInit;
    /** Extra fields appended to the FormData of every chunk. Protocol field names are reserved. */
    chunkOtherData?: Record<string, string | Blob>;
    metadata?: Record<string, any>;
    maxRetries?: number;
    timeout?: number;
    initTimeout?: number; // Default: 45000
    finalizeTimeout?: number; // Default: 120000
    headerInitialzingUpload?: HeadersInit;
    headerFinalezingUpload?: HeadersInit;
    concurrency?: number; // Default: 3
    /**
     * Aborting this signal has the same effect as `cancel()`: `upload()` resolves and the state
     * becomes CANCELLED. An already aborted signal cancels before anything is sent.
     */
    signal?: AbortSignal;
    /**
     * Browsers only (needs `online` / `offline` events on the global object, so it does nothing in Node.js).
     * When the network is lost the upload pauses by itself and resumes when it comes back;
     * chunks that fail while offline do not use their retries. Default: true.
     */
    pauseWhenOffline?: boolean;
}

export interface AdaptiveChunkSizeOptions {
    /** Wanted duration of one chunk, in seconds. Default: 10. */
    targetChunkSeconds?: number;
    /** Smallest chunk, in bytes. Default: 1 MB. */
    minChunkSize?: number;
    /** Largest chunk, in bytes. Default: 100 MB. */
    maxChunkSize?: number;
}

export interface InitializeUploadOptions{
    metadata?: Record<string, any>;
    fileHash: string;
    fileName: string;
    fileSize: number;
    fileType: string;
    endpointInit: string | URL;
    headers?: HeadersInit;
    timeout?: number;
}

export interface UploadEndpoints{
    init: string | URL;
    upload: string | URL;
    finalize: string | URL;
    /**
     * Optional. `GET <status>?mediaId=<id>` must answer `{ "uploadedChunkIndexes": number[], "chunkSize"?: number }`
     * with what the server really received. The upload then skips those chunks, so it resumes
     * even when the local cache is empty (other browser, cleared data).
     */
    status?: string | URL;
}

/** Answer of the optional `status` endpoint. */
export interface UploadStatusResponse {
    /** Indexes of the chunks the server already holds. */
    uploadedChunkIndexes: number[];
    /** Chunk size used for those chunks. Required for them to be reused. */
    chunkSize?: number;
}

export interface ChunkSizeConfig {
    defaultChunkSizeMB: number;
    slowSpeedThresholdMbps: number;
    slowSpeedChunkSizeMB: number;
    fileSizeThresholds: Array<{
        maxSizeMB: number;
        chunkSizeMB: number;
    }>;
}

export type UploadStatus = 'pending' | 'uploading' | 'success' | 'error';

export interface ChunkInfo {
    index: number;
    start: number;
    end: number;
    size: number;
    attempt: number;
    status: UploadStatus;
}

export enum UploadState {
    IDLE = 'idle',
    INITIALIZING = 'initializing',
    UPLOADING = 'uploading',
    PAUSED = 'paused',
    CANCELLED = 'cancelled',
    FINALIZING = 'finalizing',
    COMPLETED = 'completed',
    FAILED = 'failed'
}

export interface UploadResult {
    success: boolean;
    fileId?: string;
    totalChunks: number;
    totalBytes: number;
    duration: number;
    averageSpeed: number;
    finalizeUploadResponse?: FetchResponseInterface | null;
    statusResponse?: number;
}

export interface ResumeData {
    fileId: string;
    fileName: string;
    fileSize: number;
    uploadedChunks: number;
    lastChunkIndex: number;
    lastBytePosition: number;
    chunkSize: number;
    concurrency: number;
    /** Every chunk already received by the server. */
    uploadedChunkIndexes: number[];
    /** `File.lastModified` at save time: used to check that the same file is resumed. */
    lastModified: number;
}

export const DEFAULT_CONFIG: Readonly<ChunkSizeConfig> = Object.freeze({
    defaultChunkSizeMB: 50,
    slowSpeedThresholdMbps: 5,
    slowSpeedChunkSizeMB: 2,
    fileSizeThresholds: [
        { maxSizeMB: 200, chunkSizeMB: 50 },
        { maxSizeMB: 400, chunkSizeMB: 100 },
        { maxSizeMB: 800, chunkSizeMB: 300 },
        { maxSizeMB: 1000, chunkSizeMB: 500 },
        { maxSizeMB: Infinity, chunkSizeMB: 700 }
    ]
});

export interface UploadProgress {
    uploadedChunks: number;
    totalChunks: number;
    uploadedBytes: number;
    totalBytes: number;
    percentage: number;
    currentChunk: number;
    speed?: number; // bytes per second
    estimatedTimeRemaining?: number | null; // seconds
    elapsed: number;// secondes écoulées
}

export interface ChunkError {
    chunk: ChunkInfo;
    error: Error;
    attempt: number;
    willRetry: boolean;
}

/**
 * Expected response structure from initialize endpoint
 */
export interface InitializeUploadResponse {
    mediaIdFromServer?: string | number;
    sessionId?: string | number;
    uploadId?: string | number;
    mediaId?: string | number;
    message?: string | number;
    [key: string]: any; // Allow extra fields
}
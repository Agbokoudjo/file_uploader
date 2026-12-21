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
    ChunkSizeConfig,
    AdaptiveChunkSizeOptions,
    DEFAULT_CONFIG
} from "../types";

import { FetchRequest } from "@wlindabla/http_client/core";
import type { FetchRequestOptions } from "@wlindabla/http_client/types";
import type { FetchResponseInterface } from "@wlindabla/http_client/contracts";
import type { EventDispatcherInterface } from "@wlindabla/event_dispatcher";
import { HttpFileUploaderEvents } from "../events";
import { NetworkStatusEvent } from "../events/state";

/**
 * Converts any HeadersInit form (plain object, Headers instance or array of pairs)
 * into a plain object, which is the only form safeFetch copies correctly.
 * Header names are lowercased; custom headers override the defaults whatever their case.
 */
export function normalizeHeaders(
    headers?: HeadersInit,
    defaults: Record<string, string> = {}
): Record<string, string> {
    const result = new Headers({
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...defaults
    });

    const headersNew=new Headers(headers) ;
    headersNew.forEach((value, name) => result.set(name, value));

    return Object.fromEntries(result.entries());
}

export class FileUtils {
    static readonly MB = 1024 * 1024;
    static readonly GB = 1024 * 1024 * 1024;

    static bytesToMB(bytes: number): number {
        return parseFloat((bytes / this.MB).toFixed(2));
    }

    static bytesToGB(bytes: number): number {
        return parseFloat((bytes / this.GB).toFixed(2));
    }

    static formatBytes(bytes: number): string {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    static formatDuration(seconds: number): string {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = Math.floor(seconds % 60);

        if (hours > 0) return `${hours}h ${minutes}m ${secs}s`;
        if (minutes > 0) return `${minutes}m ${secs}s`;
        return `${secs}s`;
    }

    /**
     * Chunk size (bytes) that takes about `targetChunkSeconds` to send at `bytesPerSecond`,
     * rounded to 256 KB and kept between `minChunkSize` and `maxChunkSize`.
     */
    static calculateAdaptiveChunkSize(
        bytesPerSecond: number,
        { targetChunkSeconds = 10, minChunkSize = 1 * this.MB, maxChunkSize = 100 * this.MB }: AdaptiveChunkSizeOptions = {}
    ): number {
        const step = 256 * 1024;
        const wanted = Math.round((bytesPerSecond * targetChunkSeconds) / step) * step;
        return Math.max(minChunkSize, Math.min(maxChunkSize, wanted));
    }

    static calculateChunkSize(
        fileSize: number,
        speedMbps?: number,
        config: ChunkSizeConfig = DEFAULT_CONFIG
    ): number {
        const fileSizeMB = fileSize / this.MB;

        // Handle slow connections
        if (speedMbps && speedMbps < config.slowSpeedThresholdMbps) {
            return Math.min(
                config.defaultChunkSizeMB * this.MB,
                config.slowSpeedChunkSizeMB * this.MB
            );
        }

        // Adjust based on file size
        for (const threshold of config.fileSizeThresholds) {
            if (fileSizeMB <= threshold.maxSizeMB) {
                return threshold.chunkSizeMB * this.MB;
            }
        }

        return config.defaultChunkSizeMB * this.MB;
    }

   static async generateFileHash(file: File | Blob): Promise<string> {
        // Hash first 1MB
        return FileUtils.sha256(file.slice(0, 1024 * 1024));
    }

    /** SHA-256 (lowercase hex) of the whole blob. Used for the per-chunk hash. */
    static async sha256(blob: Blob): Promise<string> {
        // Blob.arrayBuffer() exists in browsers and in Node.js (FileReader does not exist in Node.js)
        const buffer = await blob.arrayBuffer();
        const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
        return Array.from(new Uint8Array(hashBuffer))
            .map(b => b.toString(16).padStart(2, '0'))
            .join('');
    }
}

/**
 * this function only are navigator environnement
 * @param progress 
 * @param media_id 
 * @param filename 
 * @param providerName 
 * @returns 
 */
export function updateProgressBarHTMLNotified(
    progress: number,
    media_id: number,
    filename: string,
    providerName = "LocalVideo"
): string {
    const progressBarId = `progress-bar-item_${providerName}_${media_id}`;
    // On cherche la barre de progression interne (celle qui a la classe .progress-bar)
    const progressBarContainer = document.querySelector(`#${progressBarId}`);
    const progressBarInner = progressBarContainer?.querySelector('.progress-bar') as HTMLElement;

    if (progressBarInner) {
        //  Mise à jour du DOM existant
        const roundedProgress = Math.round(progress);
        progressBarInner.style.width = `${progress}%`;
        progressBarInner.setAttribute('aria-valuenow', progress.toString());
        progressBarInner.innerText = `${roundedProgress}%`;

        return progressBarContainer!.innerHTML;
    } else {
        return `
            <div id="${progressBarId}" class="mb-2" style="width:100%;">
                <small class="control-label text-dark fw-bolder filename-label w-100 d-block text-truncate" title="${filename}">
                    ${filename}
                </small>
                <div class="progress">
                    <div class="progress-bar bg-success progress-bar-striped progress-bar-animated"
                         role="progressbar"
                         style="width: ${progress}%;"
                         aria-valuenow="${progress}"
                         aria-valuemin="0"
                         aria-valuemax="100">${Math.round(progress)}%</div>
                </div>
            </div>`;
    }
}

/**
 * Options for creating chunk FormData
 */
export interface ChunkFormDataOptions {
    chunkIndex: number;
    totalChunks: number;
    mediaId: string;
    fileName: string;
    fileSize: number;
    fileHash: string;
    /** SHA-256 (hex) of this chunk. Sent as `chunkHash` when set. */
    chunkHash?: string;
    /** Extra fields (UploadOptions.chunkOtherData). Must not reuse a protocol field name. */
    metadata?: Record<string, string | Blob>;
}

/** Field names written by the library: extra data may not override them. */
export const RESERVED_CHUNK_FIELDS: ReadonlySet<string> = new Set([
    'chunk', 'chunkIndex', 'chunkSize', 'totalChunks',
    'fileName', 'fileSize', 'fileHash', 'mediaId', 'chunkHash'
]);

/**
/**
 * Creates FormData for uploading a single file chunk.
 * 
 * @param chunk - The chunk blob to upload
 * @param options - Chunk upload options
 * @returns FormData ready to be sent to the server
 * 
 * @example
 * ```typescript
    * const formData = createChunkFormData(blob, {
        *   chunkIndex: 5,
        *   totalChunks: 10,
        *   mediaId: 'abc123',
        *   fileName: 'video.mp4',
        *   fileSize: 104857600,
        *   fileHash: 'sha256...'
 * });
 * ```
 */
export function createChunkFormData(
    chunk: Blob,
    options: ChunkFormDataOptions
): FormData {
    const formData = new FormData();

    // Chunk data
    formData.append('chunk', chunk);
    formData.append('chunkIndex', options.chunkIndex.toString());
    formData.append('chunkSize', chunk.size.toString());
    formData.append('totalChunks', options.totalChunks.toString());

    formData.append('fileName', options.fileName);
    formData.append('fileSize', options.fileSize.toString());
    formData.append('fileHash', options.fileHash);
    if (options.chunkHash) {
        formData.append('chunkHash', options.chunkHash);
    }

    // Media ID (returned by server after metadata registration)
    formData.append('mediaId', options.mediaId);

    // Optional additional data
    const metadata=options.metadata ;
    if (metadata) {
        for (const [key, value] of Object.entries(metadata)) {
            if (RESERVED_CHUNK_FIELDS.has(key)) {
                throw new TypeError(`"${key}" is reserved and cannot be used in chunkOtherData`);
            }
            if (typeof value === 'string' || value instanceof Blob) {
                formData.append(key, value);
            }
        }
    }

    return formData;
}

/**
 * Builder pattern for creating chunk FormData with fluent API.
 */
export class ChunkFormDataBuilder {
    private formData: FormData ;

    constructor(chunk: Blob) {
        this.formData = new FormData();

        this.formData.append('chunk', chunk);
        this.formData.append('chunkSize', chunk.size.toString());
    }

    withChunkInfo(chunkIndex: number, totalChunks: number): this {
        this.formData.append('chunkIndex', chunkIndex.toString());
        this.formData.append('totalChunks', totalChunks.toString());
        return this;
    }

    withFileInfo(fileName: string, fileSize: number, fileHash: string): this {
        this.formData.append('fileName', fileName);
        this.formData.append('fileSize', fileSize.toString());
        this.formData.append('fileHash', fileHash);
        return this;
    }

    withChunkHash(chunkHash?:string):this{
        if (chunkHash) {
            this.formData.append('chunkHash',chunkHash);
        }
        return this ;
    }

    withSessionId(sessionId: string): this {
        this.formData.append('sessionId', sessionId);
        return this;
    }

    withMetadata(metadata: Record<string, string | Blob>): this {
        for (const [key, value] of Object.entries(metadata)) {
            if (typeof value === 'string' || value instanceof Blob) {
                this.formData.append(key, value);
            }
        }
        return this;
    }

    build(): FormData {
        return this.formData;
    }
}

// Stratégie de retry configurable
interface RetryStrategyInterface {
    shouldRetry(attempt: number, maxRetries: number, error: Error): boolean;
    getDelay(attempt: number): number;
}

export class ExponentialBackoffStrategy implements RetryStrategyInterface {
    shouldRetry(attempt: number, maxRetries: number): boolean {
        return attempt < maxRetries;
    }

    getDelay(attempt: number): number {
        return Math.pow(2, attempt) * 1000;
    }
}

export class LinearBackoffStrategy implements RetryStrategyInterface {
    shouldRetry(attempt: number, maxRetries: number): boolean {
        return attempt < maxRetries;
    }

    getDelay(attempt: number): number {
        return (attempt + 1) * 1000; // 1s, 2s, 3s...
    }
}

/**
 * Sends a request through FetchRequest, so that the http_client events and subscribers apply.
 *
 * FetchRequest replaces the `signal` option with its own one: the caller's signal
 * is therefore bound to `request.cancel()`.
 */
export async function sendRequest(
    dispatcher: EventDispatcherInterface,
    options: FetchRequestOptions
): Promise<FetchResponseInterface> {
    const request = new FetchRequest(undefined, dispatcher, options);
    const signal = options.signal;
    const abort = () => request.cancel();

    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });

    try {
        return await request.handle();
    } finally {
        signal?.removeEventListener('abort', abort);
    }
}

/**
 * Runs at most `concurrency` asynchronous tasks at the same time and queues the others.
 * Replaces the `p-limit` package for the `limit(task)` call only, with no dependency:
 * it only uses Promise, so it works in browsers and in Node.js (CommonJS and ESM).
 * Like p-limit, `Infinity` is accepted and anything else below 1 or not an integer throws a TypeError.
 */
export function createLimiter(concurrency: number): <T>(task: () => Promise<T>) => Promise<T> {
    if (!((Number.isInteger(concurrency) || concurrency === Number.POSITIVE_INFINITY) && concurrency > 0)) {
        throw new TypeError('Expected `concurrency` to be a number from 1 and up');
    }

    let active = 0;
    // Queue read through a head index: Array.shift() is O(n) and gets slow with thousands of chunks
    const queue: Array<() => void> = [];
    let head = 0;

    const startNext = (): void => {
        if (active >= concurrency || head >= queue.length) return;

        const run = queue[head++]!;
        if (head === queue.length) {
            queue.length = 0;
            head = 0;
        } else if (head >= 1024 && head * 2 >= queue.length) {
            queue.splice(0, head);
            head = 0;
        }
        run();
    };

    return <T>(task: () => Promise<T>): Promise<T> =>
        new Promise<T>((resolve, reject) => {
            queue.push(() => {
                active++;
                // Promise.resolve().then(task) also turns a synchronous throw into a rejection
                Promise.resolve().then(task).then(resolve, reject).finally(() => {
                    active--;
                    startNext();
                });
            });
            startNext();
        });
}

/**
 * Browser helper: turns the `online` / `offline` events of `window` into NETWORK_ONLINE / NETWORK_OFFLINE
 * on your dispatcher, so uploads pause and resume by themselves. Call it once, at startup.
 * Does nothing (and returns a no-op) where the target has no event API, such as Node.js.
 * Returns the function that removes the listeners.
 */
export function bridgeNetworkEvents(
    dispatcher: EventDispatcherInterface,
    target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | undefined = globalThis as Partial<EventTarget> as EventTarget
): () => void {
    if (!target || typeof target.addEventListener !== 'function' || typeof target.removeEventListener !== 'function') {
        return () => { };
    }
    const onOffline = () => dispatcher.dispatch(new NetworkStatusEvent(false), HttpFileUploaderEvents.NETWORK_OFFLINE);
    const onOnline = () => dispatcher.dispatch(new NetworkStatusEvent(true), HttpFileUploaderEvents.NETWORK_ONLINE);
    target.addEventListener('offline', onOffline);
    target.addEventListener('online', onOnline);
    return () => {
        target.removeEventListener('offline', onOffline);
        target.removeEventListener('online', onOnline);
    };
}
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
    UploadState,
    UploadProgress
} from "../../types";

/**
 * Event data for UPLOAD_STATE_CHANGED
 */
export class UploadStateChangedEvent {
    constructor(
        public readonly oldState: UploadState,
        public readonly newState: UploadState,
        public readonly changedAt: number = Date.now()
    ) { }
}


/**
 * Event data for UPLOAD_CANCELLED
 */
export class UploadCancelledEvent {
    constructor(
        public readonly mediaName: string,
        public readonly totalChunks: number,
        public readonly uploadedBytes: number,
        public readonly percentage: number,
        public readonly currentChunkIndex:number,
        public readonly message: string ="Upload cancelled by user",
        public readonly cancelledAt: number = Date.now()
    ) { }
}

/**
 * Event data for UPLOAD_RESUMED
 */
export class UploadResumedEvent {
    constructor(
        public readonly mediaName: string,
        public readonly totalChunks: number,
        public readonly uploadedBytes: number,
        public readonly percentage: number,
        public readonly resumedAt: number = Date.now()
    ) { }
}

/**
 * Event data for NETWORK_OFFLINE and NETWORK_ONLINE.
 * Dispatch it yourself (Node.js, health check) or let `bridgeNetworkEvents` do it in a browser.
 */
export class NetworkStatusEvent {
    constructor(
        public readonly online: boolean,
        public readonly at: number = Date.now()
    ) { }
}

/**
 * Event data for UPLOAD_PAUSED
 */
export class UploadPausedEvent {
    constructor(
        public readonly mediaName: string,
        public readonly totalChunks: number,
        public readonly uploadedBytes: number,
        public readonly percentage: number,
        public readonly pausedAt: number = Date.now(),
        /** `user` for pause(), `offline` when the network was lost. */
        public readonly reason: 'user' | 'offline' = 'user'
    ) { }
}

/**
 * Event data for MEDIA_CHUNK_UPLOAD_SUCCESS
 */
export class UploadProgressEvent {
    constructor(
        private readonly uploadProgress: UploadProgress,
        public readonly responseData: string | Record<string, string | any> | unknown,
        public readonly httpStatus: number
    ) { }

    public get uploadedChunks(): number { return this.uploadProgress.uploadedChunks; }

    public get totalChunks(): number { return this.uploadProgress.totalChunks; }

    public get percentage(): number { return this.uploadProgress.percentage; }

    public get uploadedBytes(): number { return this.uploadProgress.uploadedBytes; }

    public get totalBytes(): number { return this.uploadProgress.totalBytes; }

    public get currentChunk(): number { return this.uploadProgress.currentChunk; }

    public get speed(): number | undefined { return this.uploadProgress.speed; }

    public get estimatedTimeRemaining(): number | undefined | null { return this.uploadProgress.estimatedTimeRemaining; }

    public get elapsed(): number { return this.uploadProgress.elapsed; }
}


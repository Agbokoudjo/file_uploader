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
import { ChunkError, ChunkInfo, UploadStatus } from "../../types";

/**
 * Event data for MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE
 */
export class ChunkUploadHttpErrorResponseEvent {
    constructor(
        public readonly errorPayload: string | Record<string, string | unknown> | unknown,
        public readonly statusResponse: number,
        public readonly urlEndpoint: string | URL | Request,
        public readonly chunkInfo: ChunkInfo
    ) { }

    public get chunkIndex(): number { return this.chunkInfo.index; }
}

/**
 * Event data for MEDIA_CHUNK_UPLOAD_STARTED
 */
export class UploadChunkStartedEvent {
    constructor(private readonly _chunkInfo: ChunkInfo) { }

    public get start(): number { return this._chunkInfo.start; }

    public get end(): number { return this._chunkInfo.end; }

    public get uploadStatus(): UploadStatus { return this._chunkInfo.status; }

    public get chunkIndex(): number { return this._chunkInfo.index; }
}

/**
 * Event data for MEDIA_CHUNK_UPLOAD_FAILED: one attempt to upload a chunk failed
 * (network error). Same properties as the plain object dispatched before 3.0.0.
 */
export class ChunkUploadFailedEvent implements ChunkError {
    constructor(
        public readonly chunk: ChunkInfo,
        public readonly error: Error,
        public readonly attempt: number,
        public readonly willRetry: boolean
    ) { }

    public get chunkIndex(): number { return this.chunk.index; }
}
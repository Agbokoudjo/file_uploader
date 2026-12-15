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
import { BaseEvent } from "@wlindabla/event_dispatcher";
import { ResumeData, UploadResult } from "../../types";

import type {
    ResponseEventInterface
} from "@wlindabla/http_client/events";

import type {
    FetchResponseInterface
} from "@wlindabla/http_client";

/**
 * Event data for MEDIA_CHUNK_UPLOAD_RESUME
 */
export class ResumeUploadEvent {
    constructor(
        private readonly __resumeData: ResumeData,
        public readonly message: string) { }

    public get mediaId(): string | number { return this.__resumeData.fileId; }

    public get fileName(): string { return this.__resumeData.fileName; }

    public get uploadedChunks(): number { return this.__resumeData.uploadedChunks; }

    public get lastChunkIndex(): number { return this.__resumeData.lastChunkIndex; }

    public get lastBytePosition(): number { return this.__resumeData.lastBytePosition; }

    public get chunkSize(): number { return this.__resumeData.chunkSize; }

    public get fileSize(): number { return this.__resumeData.fileSize; }
}

/**
 * Event data for DOWNLOAD_MEDIA_COMPLETE
 */
export class UploadMediaCompleteEvent {
    constructor(private readonly _uploadResult: UploadResult) { }

    public get success(): boolean { return this._uploadResult.success; }

    public get mediaId(): string | number { return this._uploadResult.fileId! }

    public get totalBytes(): number { return this._uploadResult.totalBytes; }

    public get totalChunks(): number { return this._uploadResult.totalChunks; }

    public get finalizeUploadHttpResponse(): any { return this._uploadResult.finalizeUploadResponse; }

    public get operationDuration(): number { return this._uploadResult.duration; }

    public get averageSpeed(): number { return this._uploadResult.averageSpeed; }
}

export class FinalizeUploadFailureEvent extends BaseEvent{
    constructor(
        public readonly error: Error,
        public readonly status?: number,
        public readonly errorData?: any,
        public readonly responseData?: any,
        public readonly isNetworkError?: boolean
    ) { super(); }
}

export class FinalizeUploadEvent extends BaseEvent implements ResponseEventInterface{
    private fetchResponse: FetchResponseInterface|null;

    constructor(
        public readonly endPoint:string|URL,
        public readonly mediaId: string,
        public readonly mediaHash: string,
        public readonly headers?: HeadersInit,
        public readonly timeout?: number
    ) {
        super();
        this.fetchResponse = null;
    }

    /**
    * Returns the response
    */
    public getResponse(): FetchResponseInterface | null {
        return this.fetchResponse;
    }

    /**
     * Sets the response
     */
    public setResponse(response: FetchResponseInterface): void {
        this.fetchResponse = response;
    }

    /**
   * Returns whether a response was set
   */
    public hasResponse(): boolean {
        return this.fetchResponse !== null;
    }
}
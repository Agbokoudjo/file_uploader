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
    InitializeUploadOptions,
    InitializeUploadResponse
} from "../../types";

import { BaseEvent } from "@wlindabla/event_dispatcher";

/**
 * Event data for Upload State INITIALIZE
 */
export class InitializingUploadEvent extends BaseEvent{
    private _mediaId: string | null;
    constructor(
        public readonly initUploadOptions: InitializeUploadOptions
    ) {
        super();
        this._mediaId = null;
    } 

    public setMediaId(_mediaUploadId: string) {
        this._mediaId = _mediaUploadId;
    }

    public get mediaId(): string {
        if (this._mediaId === null) {
            throw new Error(
                'MediaId has not been set. ' +
                'This likely means the InitializeUploadSubscriber failed. ' +
                'Check that INITIALIZE_UPLOAD event was properly handled.'
            );
        }
        return this._mediaId;
    }
}

/**
 * Event data for INITIALIZE_UPLOAD_STARTED
 */
export class InitializeUploadStartedEvent extends BaseEvent {
    constructor(
        public readonly fileName: string,
        public readonly fileSize: number,
        public readonly fileHash: string
    ) { super(); }
}

/**
 * Event data for INITIALIZE_UPLOAD_SUCCESS
 */
export class InitializeUploadSuccessEvent extends BaseEvent{
    constructor(
        public readonly status: number,
        public readonly sessionId: string,
        public readonly responseData: InitializeUploadResponse
    ) { super(); }
}

/**
 * Event data for INITIALIZE_UPLOAD_FAILURE
 */
export class InitializeUploadFailureEvent extends BaseEvent {
    constructor(
        public readonly error: Error,
        public readonly status?: number,
        public readonly errorData?: any,
        public readonly responseData?: any,
        public readonly isNetworkError?: boolean
    ) { super(); }
}


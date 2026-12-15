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
    EventSubscriberInterface,
    EventDispatcherInterface
} from "@wlindabla/event_dispatcher";

import {
    HttpFileUploaderEvents,
    InitializingUploadEvent,
    InitializeUploadStartedEvent,
    InitializeUploadSuccessEvent,
    InitializeUploadFailureEvent,
    FinalizeUploadEvent,
    FinalizeUploadFailureEvent
} from "../events";

import { safeFetch } from "@wlindabla/http_client/core";
import { HttpFetchError } from "@wlindabla/http_client/exceptions";

import { InitializeUploadResponse } from "../types";

import { InitializeUploadFailureException } from "../exceptions";

import {
    normalizeHeaders
} from "../utils";

export class InitializeUploadSubscriber implements EventSubscriberInterface {
    constructor(private readonly eventDispatcher: EventDispatcherInterface) {}

    public  getSubscribedEvents(): Record<string, string | { listener: string; priority?: number | undefined; }> {
        return {
            [HttpFileUploaderEvents.INITIALIZE_UPLOAD]: { listener: "onInitializeUpload", priority: 100}
        }
    }

    /**
    * Initializes upload session with the server.
    * 
    * @param fileHash - SHA-256 hash of the file (first 1MB)
    * @returns Session ID from server, or null if initialization failed
    * @throws {FileUploadInitializationError} If server returns error or network fails
    */
    public async onInitializeUpload(event:InitializingUploadEvent):Promise<void>{
        event.stopPropagation();
        const initialzeUploadRequestOptions = event.initUploadOptions;

        this.eventDispatcher.dispatch(
            new InitializeUploadStartedEvent(
               initialzeUploadRequestOptions.fileName,
                initialzeUploadRequestOptions.fileSize,
                initialzeUploadRequestOptions.fileHash
            ),
            HttpFileUploaderEvents.INITIALIZE_UPLOAD_STARTED
        );
            
        try {
            const response = await safeFetch({
                url:initialzeUploadRequestOptions.endpointInit,
                methodSend: 'POST',
                headers: normalizeHeaders(initialzeUploadRequestOptions.headers, {
                    'Content-Type': 'application/json'
                }),
                data: {
                    fileName:initialzeUploadRequestOptions.fileName,
                    fileSize:initialzeUploadRequestOptions.fileSize,
                    fileHash:initialzeUploadRequestOptions.fileHash,
                    fileType: initialzeUploadRequestOptions.fileType,
                    metadata: initialzeUploadRequestOptions.metadata,
                },
                responseType: "json",
                retryCount: 3,
                retryOnStatusCode: true,
                timeout: 45000
            });

            const status = response.status;
           
            // Handle error responses (4xx, 5xx)
            if (response.failed) {
                console.error(`Initialize upload failed (HTTP ${status}):`, response);

                const errorUploadFailure =new InitializeUploadFailureException(
                    response,
                    `Server returned error: HTTP ${response.status}`
                );

                this.eventDispatcher.dispatch(
                    new InitializeUploadFailureEvent(
                        errorUploadFailure,
                        status,
                        response.data),
                    HttpFileUploaderEvents.INITIALIZE_UPLOAD_FAILURE

                );
               
                throw errorUploadFailure;
            }

            const responseData = response.data as InitializeUploadResponse;

            // Validate server response struct
            if (!responseData || typeof responseData !== 'object') {
                const validationError = 'Invalid server response: expected object, got ' + typeof responseData
                console.error('Invalid response structure:', responseData);

                const err=new InitializeUploadFailureException(
                    responseData,
                    validationError
                );
                throw err;
            }
            // Extract session ID
            let sessionId =
                responseData.mediaId ||
                responseData.mediaIdFromServer ||
                responseData.sessionId ||
                responseData.uploadId;

            if (!sessionId) {
                const missingKeyError = 'Server response missing required field: "mediaId","mediaIdFromServer", "sessionId", or "uploadId"';

                console.error('Missing session ID in response:', responseData);
                const err=new InitializeUploadFailureException(
                    responseData,
                    missingKeyError
                );
                throw err;
            }

            if (typeof sessionId === "number") { sessionId = sessionId.toString(); }

            event.setMediaId(sessionId);

            this.eventDispatcher.dispatch(
                new InitializeUploadSuccessEvent(
                    status,
                    sessionId,
                    responseData
                ),
                HttpFileUploaderEvents.INITIALIZE_UPLOAD_SUCCESS
            );

        } catch (error) {
            if (error instanceof HttpFetchError) {
                this.eventDispatcher.dispatch(
                    new InitializeUploadFailureEvent(
                        error instanceof Error ? error : new Error(String(error)),
                    ),
                    HttpFileUploaderEvents.INITIALIZE_UPLOAD_FAILURE
                );
                return;
            }
            console.error('Initialize upload exception:', error);

            throw error;
        }
    }
}

export class FinalizeUploadSubscriber implements EventSubscriberInterface{

    constructor(private readonly eventDispatcher: EventDispatcherInterface) {}

    public getSubscribedEvents(): Record<string, string | { listener: string; priority?: number | undefined; }> {
        return {
            [HttpFileUploaderEvents.FINALIZE_UPLOAD]: { listener: "onFinalizeUpload", priority: 100 }
        }
    }

    public async onFinalizeUpload(event: FinalizeUploadEvent): Promise<void>{
        event.stopPropagation();
        try {
            const responseFinalizeUpload = await safeFetch({
                url: event.endPoint,
                methodSend: 'POST',
                headers: normalizeHeaders(event.headers, {
                    'Content-Type': 'application/json'
                }),
                data: { mediaId: event.mediaId, mediaHash: event.mediaHash }
            });

            event.setResponse(responseFinalizeUpload)
        } catch (error) {
            if (error instanceof HttpFetchError) {
                this.eventDispatcher.dispatch(
                    new FinalizeUploadFailureEvent(error),
                    HttpFileUploaderEvents.FINALIZE_UPLOAD_FAILURE
                );
                return;
            }

            throw error;
        }
    }
}
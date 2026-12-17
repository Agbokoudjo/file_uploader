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

import type { FetchResponseInterface } from "@wlindabla/http_client/contracts";

import { InitializeUploadResponse } from "../types";

import { InitializeUploadFailureException, FinalizeUploadFailureException } from "../exceptions";
import { normalizeHeaders, sendRequest } from "../utils";

export class InitializeUploadSubscriber implements EventSubscriberInterface {
    constructor(
        private readonly eventDispatcher: EventDispatcherInterface,
        private readonly httpDispatcher: EventDispatcherInterface = eventDispatcher
    ) {}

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
    public async onInitializeUpload(event: InitializingUploadEvent): Promise<void> {
        event.stopPropagation();
        const options = event.initUploadOptions;

        this.eventDispatcher.dispatch(
            new InitializeUploadStartedEvent(options.fileName, options.fileSize, options.fileHash),
            HttpFileUploaderEvents.INITIALIZE_UPLOAD_STARTED
        );

        let response: FetchResponseInterface | undefined;

        try {
            response = await sendRequest(this.httpDispatcher, {
                url: options.endpointInit,
                methodSend: 'POST',
                headers: normalizeHeaders(options.headers, {
                    'Content-Type': 'application/json'
                }),
                data: {
                    fileName: options.fileName,
                    fileSize: options.fileSize,
                    fileHash: options.fileHash,
                    fileType: options.fileType,
                    metadata: options.metadata,
                },
                responseType: "json",
                retryCount: 3,
                // POST is no longer retried by default since http_client 3.0.0
                retryMethods: ['POST'],
                retryOnStatusCode: true,
                timeout: options.timeout ?? 45000
            });

            if (response.failed) {
                throw new InitializeUploadFailureException(
                    response.data,
                    `Server returned error: HTTP ${response.status}`
                );
            }

            const responseData = response.data as InitializeUploadResponse;

            if (!responseData || typeof responseData !== 'object') {
                throw new InitializeUploadFailureException(
                    responseData,
                    `Invalid server response: expected object, got ${typeof responseData}`
                );
            }

            const sessionId =
                responseData.mediaId ||
                responseData.mediaIdFromServer ||
                responseData.sessionId ||
                responseData.uploadId;

            if (!sessionId) {
                throw new InitializeUploadFailureException(
                    responseData,
                    'Server response missing required field: "mediaId", "mediaIdFromServer", "sessionId", or "uploadId"'
                );
            }

            event.setMediaId(String(sessionId));

            this.eventDispatcher.dispatch(
                new InitializeUploadSuccessEvent(response.status, String(sessionId), responseData),
                HttpFileUploaderEvents.INITIALIZE_UPLOAD_SUCCESS
            );

        } catch (error) {
            const failure = error instanceof Error ? error : new Error(String(error));

            // Every failure is announced: network, HTTP status and invalid response
            this.eventDispatcher.dispatch(
                new InitializeUploadFailureEvent(failure, response?.status, response?.data, response?.data, response === undefined),
                HttpFileUploaderEvents.INITIALIZE_UPLOAD_FAILURE
            );

            throw failure;
        }
    }
}

export class FinalizeUploadSubscriber implements EventSubscriberInterface{

    constructor(
        private readonly eventDispatcher: EventDispatcherInterface,
        private readonly httpDispatcher: EventDispatcherInterface = eventDispatcher
    ) {}

    public getSubscribedEvents(): Record<string, string | { listener: string; priority?: number | undefined; }> {
        return {
            [HttpFileUploaderEvents.FINALIZE_UPLOAD]: { listener: "onFinalizeUpload", priority: 100 }
        }
    }

    public async onFinalizeUpload(event: FinalizeUploadEvent): Promise<void> {
        event.stopPropagation();
        let response: FetchResponseInterface | undefined;

        try {
            response = await sendRequest(this.httpDispatcher, {
                url: event.endPoint,
                methodSend: 'POST',
                headers: normalizeHeaders(event.headers, {
                    'Content-Type': 'application/json'
                }),
                data: { mediaId: event.mediaId, mediaHash: event.mediaHash },
                // A single attempt on purpose: replaying could assemble the file twice
                retryCount: 1,
                timeout: event.timeout ?? 120000
            });

            event.setResponse(response);

            if (response.failed) {
                throw new FinalizeUploadFailureException(response.data, response.status);
            }
        } catch (error) {
            const failure = error instanceof Error ? error : new Error(String(error));

            this.eventDispatcher.dispatch(
                new FinalizeUploadFailureEvent(failure, response?.status, response?.data, response?.data, response === undefined),
                HttpFileUploaderEvents.FINALIZE_UPLOAD_FAILURE
            );

            throw failure;
        }
    }
}
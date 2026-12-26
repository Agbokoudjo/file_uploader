// What the shared suite needs, imported from the INSTALLED package (never from ../src).
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { ChunkedFileUploader } from '@wlindabla/file_uploader/core';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '@wlindabla/file_uploader/subscribers';
import { HttpFileUploaderEvents } from '@wlindabla/file_uploader/events';
import { UploadState } from '@wlindabla/file_uploader/types';
import { NetworkStatusEvent } from '@wlindabla/file_uploader/events';
import { AuthSubscriber } from '@wlindabla/http_client';

export const lib = {
    ChunkedFileUploader, InitializeUploadSubscriber, FinalizeUploadSubscriber,
    HttpFileUploaderEvents, UploadState, AuthSubscriber, NetworkStatusEvent,
    createDispatcher: () => new NodeEventDispatcher()
};

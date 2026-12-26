import { BrowserEventDispatcher } from '@wlindabla/event_dispatcher';
import { InitializeUploadSubscriber, FinalizeUploadSubscriber } from '@wlindabla/file_uploader/subscribers';
import { bridgeNetworkEvents } from '@wlindabla/file_uploader/utils';

// ONE dispatcher for the whole application, created at MODULE level: inside a component, StrictMode would build it twice.
export const dispatcher = new BrowserEventDispatcher();
dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
bridgeNetworkEvents(dispatcher); // window online/offline -> NETWORK_OFFLINE / NETWORK_ONLINE, once

import { describe, expect, it, vi } from 'vitest';
import { NodeEventDispatcher } from '@wlindabla/event_dispatcher/node';
import { bridgeNetworkEvents } from '../src/utils';
import { HttpFileUploaderEvents } from '../src/events';
import { NetworkStatusEvent } from '../src/events/state';

describe('bridgeNetworkEvents', () => {
    it('turns window online/offline events into dispatcher events and can be removed', () => {
        const target = new EventTarget();
        const dispatcher = new NodeEventDispatcher();
        const seen: Array<[string, boolean]> = [];
        dispatcher.addListener(HttpFileUploaderEvents.NETWORK_OFFLINE, (e: NetworkStatusEvent) => seen.push(['offline', e.online]));
        dispatcher.addListener(HttpFileUploaderEvents.NETWORK_ONLINE, (e: NetworkStatusEvent) => seen.push(['online', e.online]));

        const stop = bridgeNetworkEvents(dispatcher, target);
        target.dispatchEvent(new Event('offline'));
        target.dispatchEvent(new Event('online'));
        expect(seen).toEqual([['offline', false], ['online', true]]);

        stop();
        target.dispatchEvent(new Event('offline'));
        expect(seen).toHaveLength(2);
    });

    it('is a harmless no-op where there is no event API (Node.js)', () => {
        const dispatcher = new NodeEventDispatcher();
        const spy = vi.spyOn(dispatcher, 'dispatch');
        const stop = bridgeNetworkEvents(dispatcher, {} as EventTarget);
        expect(() => stop()).not.toThrow();
        expect(spy).not.toHaveBeenCalled();
    });
});
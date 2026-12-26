import { useCallback, useEffect, useRef, useState } from 'react';
import { ChunkedFileUploader } from '@wlindabla/file_uploader/core';
import { HttpFileUploaderEvents as Ev } from '@wlindabla/file_uploader/events';
import { UploadState } from '@wlindabla/file_uploader/types';
import { dispatcher } from './uploader';
import { endpoints } from './env';

const cache = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };

export interface UploadOptions {
    chunkSize: number; concurrency: number; chunkHash: boolean; status: boolean; adaptive: boolean; metadata?: Record<string, unknown>;
}
export const defaultOptions: UploadOptions = { chunkSize: 512 * 1024, concurrency: 3, chunkHash: false, status: true, adaptive: false };

export interface UploadView {
    state: UploadState; percentage: number; chunks: string; sha256: string | null; path: string | null; error: string | null;
    pausedBy: string | null; log: string[];
}
const empty: UploadView = { state: UploadState.IDLE, percentage: 0, chunks: '', sha256: null, path: null, error: null, pausedBy: null, log: [] };

/**
 * One upload at a time. Aborting the controller (Cancel button or unmount) cancels it.
 * The dispatcher is shared by the whole app and events do not say which uploader sent them,
 * so each hook keeps only the events of ITS file (same size).
 */
export function useFileUpload() {
    const [view, setView] = useState<UploadView>(empty);
    const controller = useRef<AbortController | null>(null);
    const uploader = useRef<ChunkedFileUploader | null>(null);

    const cancel = useCallback(() => controller.current?.abort(), []);
    const pause = useCallback(() => uploader.current?.pause(), []);
    const resume = useCallback(() => uploader.current?.resume(), []);

    // Leaving the component cancels a running upload
    useEffect(() => () => controller.current?.abort(), []);

    const start = useCallback(async (file: File, options: UploadOptions = defaultOptions) => {
        controller.current?.abort();
        const abort = new AbortController();
        controller.current = abort;
        const mine = (fn: () => void) => { if (controller.current === abort) fn(); };
        const log = (line: string) => mine(() => setView(v => ({ ...v, log: [...v.log.slice(-60), line] })));

        const up = new ChunkedFileUploader(dispatcher, cache, {
            chunkSize: options.adaptive ? undefined : options.chunkSize,
            adaptiveChunkSize: options.adaptive ? { minChunkSize: 256 * 1024, maxChunkSize: 32 * 1024 * 1024 } : undefined,
            concurrency: options.concurrency, chunkHash: options.chunkHash, signal: abort.signal, metadata: options.metadata
        });
        uploader.current = up;

        const mineEvent = (e: { totalBytes?: number }) => e.totalBytes === undefined || e.totalBytes === file.size;
        const subs: Array<[string, (e: any) => void]> = [
            [Ev.MEDIA_CHUNK_UPLOAD_SUCCESS, e => mineEvent(e) && mine(() =>
                setView(v => ({ ...v, percentage: e.percentage, chunks: `${e.uploadedChunks}/${e.totalChunks}` })))],
            [Ev.UPLOAD_COMPLETE, e => mineEvent(e) && mine(() => setView(v => ({ ...v,
                sha256: e.finalizeUploadHttpResponse?.data?.sha256 ?? null, path: e.finalizeUploadHttpResponse?.data?.path ?? null })))],
            [Ev.UPLOAD_PAUSED, e => mine(() => { setView(v => ({ ...v, state: UploadState.PAUSED, pausedBy: e.reason })); log(`paused (${e.reason})`); })],
            [Ev.UPLOAD_RESUMED, () => mine(() => { setView(v => ({ ...v, state: UploadState.UPLOADING, pausedBy: null })); log('resumed'); })],
            [Ev.NETWORK_OFFLINE, () => log('NETWORK_OFFLINE')],
            [Ev.NETWORK_ONLINE, () => log('NETWORK_ONLINE')],
            [Ev.MEDIA_CHUNK_UPLOAD_HTTP_ERROR_RESPONSE, () => log('a chunk got an HTTP error, retrying')]
        ];
        for (const [name, fn] of subs) dispatcher.addListener(name, fn);

        try {
            setView({ ...empty, state: UploadState.UPLOADING, log: [`start ${file.name}`] });
            await up.withFile(file).withEndpoints(endpoints(options.status)).upload();
            mine(() => setView(v => ({ ...v, state: up.getState(), log: [...v.log, up.getState()] })));
        } catch (error) {
            mine(() => setView(v => ({ ...v, state: UploadState.FAILED, error: (error as Error).message })));
        } finally {
            for (const [name, fn] of subs) dispatcher.removeListener(name, fn);
        }
    }, []);

    return { view, start, cancel, pause, resume };
}

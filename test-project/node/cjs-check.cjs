// The same package from a CommonJS project, plus a real upload.
const { NodeEventDispatcher } = require('@wlindabla/event_dispatcher/node');
const { ChunkedFileUploader } = require('@wlindabla/file_uploader/core');
const { InitializeUploadSubscriber, FinalizeUploadSubscriber } = require('@wlindabla/file_uploader/subscribers');
const { HttpFileUploaderEvents } = require('@wlindabla/file_uploader/events');
const { UploadState } = require('@wlindabla/file_uploader/types');

(async () => {
    const { startServer } = await import('../server/server.mjs'); // the server is ESM
    const { port, close } = await startServer(0);
    const dispatcher = new NodeEventDispatcher();
    dispatcher.addSubscriber(new InitializeUploadSubscriber(dispatcher));
    dispatcher.addSubscriber(new FinalizeUploadSubscriber(dispatcher));
    let answer;
    dispatcher.addListener(HttpFileUploaderEvents.UPLOAD_COMPLETE, e => { answer = e.finalizeUploadHttpResponse.data; });
    const file = new File([new Uint8Array(700 * 1024).fill(7)], 'cjs.bin');
    const api = `http://127.0.0.1:${port}`;
    const uploader = new ChunkedFileUploader(dispatcher, { getItem: async () => null, setItem: async () => {} }, { chunkSize: 256 * 1024, chunkHash: true })
        .withFile(file).withEndpoints({ init: `${api}/init`, upload: `${api}/upload`, finalize: `${api}/finalize` });
    await uploader.upload();
    await close();
    const ok = uploader.getState() === UploadState.COMPLETED && answer.size === file.size;
    console.log(`  ${ok ? 'ok   ' : 'FAIL '} CommonJS upload (state ${uploader.getState()}, ${answer?.size} bytes)`);
    process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

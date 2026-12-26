# test-project-react

A real **React 19** application (Vite) that uses your local build of `@wlindabla/file_uploader` against a real Node
API. It runs in **StrictMode** and on **two origins** (page on `localhost:5173`, API on `127.0.0.1:3100`), so React's
double mounting and real CORS are part of the test. You choose the file to upload.

## Run it

From the library root, build it once (`yarn build`), then:

```bash
cd test-project-react
npm run setup        # packs the library like npm would, installs React, Vite, Playwright and Chromium
npm run test:e2e     # starts the API and the app, drives Chromium, prints the result
```

| Command | What it does |
|---|---|
| `npm run server` then `npm run dev` | use the page by hand on <http://localhost:5173> and choose your own file |
| `npm run test:e2e -- --prod` | same checks on the production build (`vite build` + `vite preview`, no double mount) |
| `npm run test:e2e -- --headed` | shows the browser while it runs |
| `npm run typecheck` | TypeScript check of the app against the library types |

After a change in the library: `yarn build` in the root, then `npm run setup` here again.

## What is tested

| Part | What it proves |
|---|---|
| Effect upload (`EffectUpload`) | in development the effect runs twice: the cleanup cancels the first upload, the second resumes it from the server. ONE session on the server and ONE finalize, the assembled file is identical |
| Your file (`YourFile`) | file input, options, Start / Pause / Resume / Cancel. Cancel then Start sends only the missing chunks; `chunkHash` is checked by the server |
| Offline | Playwright switches the network off: the upload pauses by itself (`reason: offline`), back online it finishes |
| Unmount | leaving the component aborts its upload |
| Console | the e2e script fails on any React warning or uncaught error |

## How to use the library in a React app (see `src/uploader.ts` and `src/useFileUpload.ts`)

- Create the dispatcher, register the subscribers and call `bridgeNetworkEvents(dispatcher)` at **module level**.
  Inside a component StrictMode builds them twice and every request would be sent twice.
- Give each upload an `AbortController` and pass `signal`: the effect cleanup (or the Cancel button) aborts it.
- Events do not say which uploader sent them: the hook keeps only the events of its own file (`totalBytes`).

## Notes

- `CHROMIUM_PATH=/path/to/chrome npm run test:e2e` uses an already installed Chromium instead of the Playwright one.
- The API is a copy of `../test-project/server/server.mjs`; this folder stands alone. Received files are kept in
  `$TMPDIR/file-uploader-test-uploads`.

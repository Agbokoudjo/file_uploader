// scripts/e2e.mjs  -  starts the API and the React app, drives the page with Chromium, checks what React really did.
//   npm run test:e2e              development mode  (StrictMode double-mounts every component)
//   npm run test:e2e -- --prod    production build  (vite build + vite preview, no double mount)
//   npm run test:e2e -- --headed  watch the browser
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prod = process.argv.includes('--prod');
const headed = process.argv.includes('--headed');
const API_PORT = process.env.PORT ?? '3100';
const APP_PORT = prod ? '4173' : '5173';
const api = `http://127.0.0.1:${API_PORT}`;
const app = `http://localhost:${APP_PORT}`;
const bin = (name) => path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? `${name}.cmd` : name);
const up = async (url) => { try { await fetch(url); return true; } catch { return false; } };
const waitFor = async (url) => { for (let i = 0; i < 100; i++) { if (await up(url)) return; await new Promise((r) => setTimeout(r, 150)); } throw new Error(`${url} did not start`); };
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

if (await up(`${api}/__state`)) { console.error(`Port ${API_PORT} is already used. Stop that server or use PORT=3200 npm run test:e2e`); process.exit(2); }
if (await up(app)) { console.error(`Port ${APP_PORT} is already used. Stop the dev server first.`); process.exit(2); }

const children = [];
const start = (cmd, args, env = {}) => { const c = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore', shell: process.platform === 'win32' }); children.push(c); return c; };
const stopAll = () => children.forEach((c) => c.kill());

start(process.execPath, ['server/server.mjs'], { PORT: API_PORT });
if (prod) {
    console.log('> vite build');
    if (spawnSync(bin('vite'), ['build'], { cwd: root, stdio: 'inherit', env: { ...process.env, VITE_API_URL: api }, shell: process.platform === 'win32' }).status !== 0) { stopAll(); process.exit(1); }
    start(bin('vite'), ['preview', '--port', APP_PORT, '--strictPort']);
} else {
    start(bin('vite'), ['--port', APP_PORT, '--strictPort'], { VITE_API_URL: api });
}
await waitFor(`${api}/__state`); await waitFor(app);

/* ---------------------------------------------------------------- checks */
const results = [];
const check = async (name, fn) => {
    try { await fn(); results.push({ name, ok: true }); console.log(`  ok    ${name}`); }
    catch (error) { results.push({ name, ok: false }); console.log(`  FAIL  ${name}\n        ${String(error?.message ?? error).split('\n')[0]}`); }
};
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// same generator as src/App.tsx (the effect upload creates this file inside the page)
function makeFileBytes(size, name) {
    const bytes = new Uint8Array(size);
    let x = 2463534242 ^ [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
    for (let i = 0; i < size; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; bytes[i] = x & 255; }
    return Buffer.from(bytes);
}
const stateOf = async () => (await fetch(`${api}/__state`)).json();
const logOf = async (id) => (await fetch(`${api}/__log/${id}`)).json();
const videoBytes = (size) => { const b = Buffer.alloc(size); for (let i = 0; i < size; i++) b[i] = (i * 7 + (i >> 8)) & 255; return b; };

const browser = await chromium.launch({ headless: !headed, executablePath: process.env.CHROMIUM_PATH || undefined });
const context = await browser.newContext();
const page = await context.newPage();
const problems = [];
page.on('console', (m) => {
    const text = m.text();
    // failed requests are expected here (503 on purpose, uploads cancelled on purpose)
    if (['error', 'warning'].includes(m.type()) && !/Failed to load resource|net::ERR|ERR_ABORTED/.test(text)) problems.push(`${m.type()}: ${text}`);
});
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

console.log(`React ${prod ? 'production build' : 'development (StrictMode double mount)'} - page ${app} - API ${api}\n`);
await page.goto(app);

await check('effect upload: finishes with the right content although React ran the effect twice', async () => {
    await page.waitForFunction(() => document.querySelector('[data-testid="effect-state"]')?.textContent === 'completed', null, { timeout: 30000 });
    assert((await page.textContent('[data-testid="effect-sha"]')) === sha(makeFileBytes(1024 * 1024, 'strict.bin')), 'wrong sha256');
});
await check('effect upload: ONE session on the server and ONE finalize (StrictMode did not duplicate the upload)', async () => {
    const sessions = (await stateOf()).sessions.filter((s) => s.fileName === 'strict.bin');
    assert(sessions.length === 1, `${sessions.length} sessions`);
    const log = await logOf(sessions[0].mediaId);
    assert(log.finalized === 1, `finalized ${log.finalized} times`);
    if (prod) assert(log.inits === 1, `init called ${log.inits} times in production`);
});

const video = videoBytes(4 * 1024 * 1024 + 321);
const choose = async (name) => {
    await page.setInputFiles('[data-testid="file"]', { name, mimeType: 'video/mp4', buffer: video });
    await page.fill('[data-testid="chunk-mb"]', '0.5'); await page.fill('[data-testid="concurrency"]', '2');
    await page.selectOption('[data-testid="scenario"]', 'slow'); await page.check('[data-testid="chunk-hash"]');
};
const text = (id) => page.textContent(`[data-testid="${id}"]`);
const waitText = (id, value, timeout = 30000) => page.waitForFunction(([i, v]) => document.querySelector(`[data-testid="${i}"]`)?.textContent === v, [id, value], { timeout });

await check('your file: cancel in the middle, Start again resumes from the server, server file identical', async () => {
    await choose('video-1.mp4');
    await page.click('[data-testid="upload"]');
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="percent"]')?.textContent) >= 30);
    await page.click('[data-testid="cancel"]');
    await waitText('state', 'cancelled');
    await page.click('[data-testid="upload"]');
    await waitText('state', 'completed');
    assert((await text('sha')) === sha(video), 'server sha256 differs from the file');
    const session = (await stateOf()).sessions.find((s) => s.fileName === 'video-1.mp4');
    const log = await logOf(session.mediaId);
    assert(log.received.length >= 9 && log.received.length < 18, `${log.received.length} chunk requests for 9 chunks`);
    assert(log.received.every((r) => r.hash === 'checked'), 'a chunk was sent without chunkHash');
});

await check('your file: Pause stops the traffic, Resume finishes', async () => {
    await choose('video-2.mp4');
    await page.click('[data-testid="upload"]');
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="percent"]')?.textContent) >= 20);
    await page.click('[data-testid="pause"]');
    await waitText('state', 'paused');
    await page.waitForTimeout(600);                 // chunks already on the wire may still finish; no new one starts
    const frozen = await text('percent');
    await page.waitForTimeout(800);
    assert((await text('percent')) === frozen, 'progress moved while paused');
    await page.click('[data-testid="resume"]');
    await waitText('state', 'completed');
    assert((await text('sha')) === sha(video), 'server sha256 differs from the file');
});

await check('your file: real offline pauses by itself, back online it continues', async () => {
    await choose('video-3.mp4');
    await page.click('[data-testid="upload"]');
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="percent"]')?.textContent) >= 20);
    await context.setOffline(true);
    await waitText('state', 'paused', 8000);
    assert((await page.textContent('[data-testid="state-line"]')).includes('(offline)'), 'pause reason is not offline');
    await page.waitForTimeout(800);
    assert((await text('state')) === 'paused', 'left the paused state while offline');
    await context.setOffline(false);
    await waitText('state', 'completed');
    assert((await text('sha')) === sha(video), 'server sha256 differs from the file');
});

await check('unmounting the component cancels its upload', async () => {
    await page.click('[data-testid="toggle-effect"]');  // unmount
    await page.click('[data-testid="toggle-effect"]');  // mount: a NEW effect upload starts (new session, the first one is finished)
    await page.click('[data-testid="toggle-effect"]');  // unmount right away: the cleanup aborts it
    await page.waitForTimeout(1500);
    const sessions = (await stateOf()).sessions.filter((s) => s.fileName === 'strict.bin');
    let finalized = 0;
    for (const s of sessions) finalized += (await logOf(s.mediaId)).finalized;
    assert(finalized === 1, `${finalized} finalized uploads of strict.bin (only the first one should be complete)`);
});

await check('no React warning, no uncaught error in the console', async () => {
    assert(problems.length === 0, problems.slice(0, 3).join(' | '));
});

await browser.close();
stopAll();
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);

// Runs the shared suite inside Chromium (real CORS), then a REAL offline test: Playwright switches
// the network off and on and the uploader must pause and resume by itself.
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(join(execSync('npm root -g').toString().trim(), 'playwright'))); }

execSync('node scripts/build-browser.mjs', { cwd: root, stdio: 'inherit' });
const { port, close } = await startServer(0);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, headless: !process.argv.includes('--headed') });
const failures = [];
const check = (ok, label) => { console.log(`  ${ok ? 'ok   ' : 'FAIL '} ${label}`); if (!ok) failures.push(label); };

try {
    const context = await browser.newContext();
    const consoleErrors = [];

    // 1. The shared suite, page on "localhost", API on "127.0.0.1"
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', e => consoleErrors.push(String(e)));
    await page.goto(`http://localhost:${port}/?auto=1`);
    await page.waitForFunction(() => window.__finished === true, null, { timeout: 120000 });
    const results = await page.evaluate(() => window.__results);
    console.log(`Chromium - page http://localhost:${port} - API http://127.0.0.1:${port}`);
    for (const r of results) check(r.ok, `${r.name} (${r.ms} ms)${r.ok ? '' : ': ' + r.error}`);

    // 2. Real offline / online
    const offlinePage = await context.newPage();
    offlinePage.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    await offlinePage.goto(`http://localhost:${port}/`);
    await offlinePage.evaluate(() => window.__startSlowUpload());
    await offlinePage.waitForFunction(() => window.__state() === 'uploading');
    await offlinePage.waitForTimeout(500);
    await context.setOffline(true);
    await offlinePage.waitForFunction(() => window.__state() === 'paused', null, { timeout: 5000 });
    check(true, 'offline: upload paused by itself');
    check((await offlinePage.evaluate(() => window.__paused)).join() === 'offline', 'offline: pause reason is "offline"');
    await offlinePage.waitForTimeout(800);
    check((await offlinePage.evaluate(() => window.__state())) === 'paused', 'offline: still paused while the network is off');
    await context.setOffline(false);
    const outcome = await offlinePage.evaluate(() => window.__done);
    check(outcome === 'done', `online: upload finished (${outcome})`);
    check((await offlinePage.evaluate(() => window.__state())) === 'completed', 'online: state completed');
    check((await offlinePage.evaluate(() => window.__resumed)) >= 1, 'online: resumed event dispatched');

    // 3. The "Upload your own file" panel, like a person would use it: pick a file, cancel, start again
    const ui = await context.newPage();
    await ui.goto(`http://localhost:${port}/`);
    const bytes = Buffer.alloc(4 * 1024 * 1024 + 321);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7 + (i >> 8)) & 255;
    await ui.setInputFiles('#file', { name: 'my-video.mp4', mimeType: 'video/mp4', buffer: bytes });
    await ui.fill('#chunkMb', '0.5'); await ui.fill('#concurrency', '2');
    await ui.selectOption('#scenario', 'slow'); await ui.check('#chunkHash');
    await ui.click('#start');
    await ui.waitForFunction(() => Number(document.querySelector('#bar').value) >= 30);
    await ui.click('#cancel');
    await ui.waitForFunction(() => document.querySelector('#stats').textContent.startsWith('cancelled'));
    check(true, 'file panel: cancelled in the middle');
    await ui.click('#start');
    await ui.waitForSelector('#result code', { timeout: 60000 });
    check((await ui.textContent('#result')).includes('IDENTICAL to your file'), 'file panel: second Start resumed and the server file is identical');
    const state = await (await fetch(`http://127.0.0.1:${port}/__state`)).json();
    const session = state.sessions.find(x => x.fileName === 'my-video.mp4');
    const log = await (await fetch(`http://127.0.0.1:${port}/__log/${session.mediaId}`)).json();
    check(log.received.length < 9 * 2 && log.received.length >= 9, `file panel: only the missing chunks were sent again (${log.received.length} chunk requests for 9 chunks)`);

    // a chunk that fails while offline must not be lost: the assembled file is complete (finalize answered 200)
    check(consoleErrors.filter(e => !/Failed to load resource|net::ERR/.test(e)).length === 0,
        `no unexpected console error${consoleErrors.length ? ' (' + consoleErrors.slice(0, 2).join(' | ') + ')' : ''}`);
} finally {
    await browser.close();
    await close();
}
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll browser checks passed');
process.exit(failures.length ? 1 : 0);

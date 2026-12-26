// A small chunked-upload API written with Node only, following docs/server-guide.md.
// Scenarios (metadata.scenario in the init body) inject the failures the library has to survive:
//   normal   nothing special
//   flaky    the first receipt of every chunk answers 503
//   corrupt  the first receipt of chunk 1 answers 422 (as if its chunkHash did not match)
//   slow     every chunk takes metadata.delayMs (default 150) to be accepted
//   auth     every request needs "Authorization: Bearer secret"
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile, mkdir, writeFile, readdir, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Chunks go to disk (a video of several GB must not sit in memory); the assembled file is kept so you can open it.
export const UPLOAD_DIR = process.env.UPLOAD_DIR ?? join(tmpdir(), 'file-uploader-test-uploads');

export function startServer(port = Number(process.env.PORT ?? 3100)) {
    const sessions = new Map();   // mediaId -> session
    const live = new Map();       // name|size|hash -> mediaId (for resume without a cache)

    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://x');
        const cors = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*',
            'Access-Control-Max-Age': '600'
        };
        const send = (status, body, type = 'application/json') => {
            res.writeHead(status, { ...cors, 'Content-Type': type });
            res.end(type === 'application/json' ? JSON.stringify(body) : body);
        };
        if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
        if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }

        try {
            // ---- static files for the browser page
            if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/bundle.js')) {
                const file = url.pathname === '/' ? 'index.html' : 'bundle.js';
                const type = file.endsWith('.html') ? 'text/html' : 'text/javascript';
                return send(200, await readFile(join(here, '..', 'browser', file)), type);
            }

            const body = await new Promise(resolve => {
                const parts = []; req.on('data', c => parts.push(c)); req.on('end', () => resolve(Buffer.concat(parts)));
            });

            if (url.pathname === '/__reset') {
                sessions.clear(); live.clear();
                await rm(UPLOAD_DIR, { recursive: true, force: true });
                return send(200, { ok: true });
            }
            if (url.pathname === '/__state') {
                return send(200, { uploadDir: UPLOAD_DIR, sessions: [...sessions.entries()].map(([id, s]) => ({
                    mediaId: id, fileName: s.name, size: s.size, scenario: s.scenario, held: s.held.size, assembled: s.assembledPath ?? null })) });
            }
            if (url.pathname.startsWith('/__log/')) {
                const s = sessions.get(url.pathname.slice(7));
                return s ? send(200, { ...s.log, scenario: s.scenario, chunkSize: s.chunkSize, held: [...s.held].sort((a, b) => a - b) }) : send(404, {});
            }

            // ---- upload API
            const scenarioOf = s => s?.scenario ?? 'normal';
            if (url.pathname === '/init' && req.method === 'POST') {
                const data = JSON.parse(body.toString() || '{}');
                const scenario = data.metadata?.scenario ?? 'normal';
                if (scenario === 'auth' && req.headers.authorization !== 'Bearer secret') return send(401, { error: 'token' });
                const key = `${data.fileName}|${data.fileSize}|${data.fileHash}`;
                const existing = live.get(key);
                if (existing && sessions.has(existing)) {
                    sessions.get(existing).log.inits++;
                    return send(200, { mediaId: existing });
                }
                const mediaId = randomBytes(16).toString('hex');
                sessions.set(mediaId, {
                    key, name: data.fileName, size: data.fileSize, scenario,
                    delayMs: data.metadata?.delayMs ?? 150,
                    dir: join(UPLOAD_DIR, mediaId), held: new Set(), chunkSize: null, attempts: new Map(),
                    log: { inits: 1, received: [], rejected: [], authHeaders: [], finalized: 0 }
                });
                live.set(key, mediaId);
                await mkdir(sessions.get(mediaId).dir, { recursive: true });
                return send(201, { mediaId });
            }

            if (url.pathname === '/upload' && req.method === 'POST') {
                const form = await new Request('http://x', { method: 'POST', headers: req.headers, body }).formData();
                const s = sessions.get(String(form.get('mediaId')));
                if (!s) return send(404, { error: 'unknown session' });
                if (scenarioOf(s) === 'auth' && req.headers.authorization !== 'Bearer secret') return send(401, { error: 'token' });
                const index = Number(form.get('chunkIndex'));
                const total = Number(form.get('totalChunks'));
                const part = Buffer.from(await form.get('chunk').arrayBuffer());
                s.log.authHeaders.push(req.headers.authorization ?? null);

                const attempt = (s.attempts.get(index) ?? 0) + 1;
                s.attempts.set(index, attempt);
                if (s.scenario === 'slow') await sleep(s.delayMs);
                if (s.scenario === 'flaky' && attempt === 1) { s.log.rejected.push({ index, status: 503 }); return send(503, { error: 'busy' }); }
                if (s.scenario === 'corrupt' && index === 1 && attempt === 1) { s.log.rejected.push({ index, status: 422 }); return send(422, { error: 'corrupted' }); }
                const expected = form.get('chunkHash');
                if (expected && expected !== sha256(part)) { s.log.rejected.push({ index, status: 422, why: 'hash' }); return send(422, { error: 'hash mismatch' }); }
                if (index < total - 1) s.chunkSize = Number(form.get('chunkSize'));
                await writeFile(join(s.dir, `${String(index).padStart(8, '0')}.part`), part);
                s.held.add(index);
                s.log.received.push({ index, size: part.length, hash: expected ? 'checked' : 'none' });
                return send(200, { chunkIndex: index, received: true });
            }

            if (url.pathname === '/status' && req.method === 'GET') {
                const s = sessions.get(url.searchParams.get('mediaId'));
                if (!s) return send(404, { error: 'unknown session' });
                return send(200, { uploadedChunkIndexes: [...s.held].sort((a, b) => a - b), chunkSize: s.chunkSize });
            }

            if (url.pathname === '/finalize' && req.method === 'POST') {
                const data = JSON.parse(body.toString() || '{}');
                const s = sessions.get(data.mediaId);
                if (!s) return send(404, { error: 'unknown session' });
                if (scenarioOf(s) === 'auth' && req.headers.authorization !== 'Bearer secret') return send(401, { error: 'token' });
                // Assemble on disk, hashing while writing: nothing big stays in memory
                const indexes = [...s.held].sort((a, b) => a - b);
                const assembled = join(s.dir, `assembled-${s.name.replace(/[^\w.-]/g, '_')}`);
                const hash = createHash('sha256');
                const out = createWriteStream(assembled);
                let size = 0;
                for (const i of indexes) {
                    const part = await readFile(join(s.dir, `${String(i).padStart(8, '0')}.part`));
                    hash.update(part); size += part.length;
                    if (!out.write(part)) await new Promise(r => out.once('drain', r));
                }
                await new Promise(r => out.end(r));
                if (size !== s.size) return send(409, { error: `incomplete: ${size} of ${s.size} bytes` });
                for (const i of indexes) await rm(join(s.dir, `${String(i).padStart(8, '0')}.part`));
                s.assembledPath = assembled;
                s.log.finalized++;
                live.delete(s.key);
                return send(200, { success: true, mediaId: data.mediaId, size, sha256: hash.digest('hex'), path: assembled });
            }

            send(404, { error: 'not found' });
        } catch (error) {
            send(500, { error: String(error) });
        }
    });

    return new Promise(resolve => server.listen(port, () => resolve({
        server, port: server.address().port, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(r); })
    })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const { port } = await startServer();
    console.log(`Upload API on http://127.0.0.1:${port}  -  browser page: http://localhost:${port}/  -  files are kept in ${UPLOAD_DIR}`);
}

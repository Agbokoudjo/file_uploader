// Runs the shared suite from Node (ESM) against the real server.
import { startServer } from '../server/server.mjs';
import { runSuite } from '../shared/suite.mjs';
import { lib } from './lib.mjs';

const { port, close } = await startServer(0);
console.log(`Node ${process.version} - ESM - API on port ${port}`);
const results = await runSuite(lib, { api: `http://127.0.0.1:${port}`, only: process.argv[2], log: console.log });
await close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
for (const f of failed) console.log(`\n--- ${f.name}\n${f.error}`);
process.exit(failed.length ? 1 : 0);

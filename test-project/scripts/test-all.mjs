import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const steps = [
    ['Entry points (ESM)', ['node/exports-check.mjs']],
    ['CommonJS', ['node/cjs-check.cjs']],
    ['Node suite (ESM)', ['node/run.mjs']],
    ...(process.argv.includes('--browser') ? [['Browser (Chromium)', ['scripts/browser-e2e.mjs']]] : [])
];
let failed = 0;
for (const [label, args] of steps) {
    console.log(`\n== ${label}`);
    if (spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' }).status !== 0) failed++;
}
console.log(failed ? `\n${failed} step(s) failed` : '\nAll steps passed');
process.exit(failed ? 1 : 0);

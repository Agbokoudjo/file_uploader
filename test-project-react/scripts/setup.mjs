// scripts/setup.mjs  -  packs YOUR local build of the library (as npm would publish it) and installs everything.
// Run from test-project-react/ :   npm run setup
// Prerequisite: the library is built (yarn build in the parent folder).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packLibrary } from './pack.mjs';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: here, stdio: 'inherit', shell: process.platform === 'win32' });

console.log('> packing the library (scripts skipped)');
const { tgz } = packLibrary(here);

// keep package.json pointing at the file that was just packed (its name contains the version)
const pkgPath = path.join(here, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
pkg.dependencies['@wlindabla/file_uploader'] = `file:${tgz}`;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

console.log(`> installing ${tgz} and the other dependencies`);
run('npm', ['install', '--no-audit', '--no-fund']);
console.log('> installing Chromium for the browser test (npm run test:e2e)');
try { run('npx', ['playwright', 'install', 'chromium']); }
catch { console.warn('! Chromium could not be installed here: run  npx playwright install chromium  yourself before npm run test:e2e.'); }
console.log('\nDone. Next:  npm run test:e2e   (or npm run server + npm run dev, then open http://localhost:5173)');

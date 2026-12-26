// Packs the built library like npm would publish it (dist + the files listed in package.json "files").
// The copy has no scripts, so "prepare" does not rebuild the library during the pack.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const root = join(here, '..', '..');

/** Packs the library into `destination` and returns { tgz, version }. */
export function packLibrary(destination) {
    if (!existsSync(join(root, 'dist'))) throw new Error('Build the library first: yarn build (in the parent folder)');
    const stage = join(destination, '.stage');
    rmSync(stage, { recursive: true, force: true });
    mkdirSync(join(stage, 'package'), { recursive: true });
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    for (const entry of pkg.files ?? ['dist']) {
        if (existsSync(join(root, entry))) cpSync(join(root, entry), join(stage, 'package', entry), { recursive: true });
    }
    delete pkg.scripts; delete pkg.packageManager;
    writeFileSync(join(stage, 'package', 'package.json'), JSON.stringify(pkg, null, 2));
    for (const f of readdirSync(destination)) if (/^wlindabla-file_uploader-.*\.tgz$/.test(f)) rmSync(join(destination, f));
    execFileSync('npm', ['pack', '--pack-destination', destination], { cwd: join(stage, 'package'), stdio: 'inherit', shell: process.platform === 'win32' });
    rmSync(stage, { recursive: true, force: true });
    return { tgz: `wlindabla-file_uploader-${pkg.version}.tgz`, version: pkg.version };
}

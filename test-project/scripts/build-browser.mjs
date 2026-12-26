import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
await build({
    entryPoints: [join(here, '..', 'browser', 'main.js')],
    outfile: join(here, '..', 'browser', 'bundle.js'),
    bundle: true, format: 'iife', platform: 'browser', target: 'es2022', sourcemap: false
});
console.log('browser/bundle.js built from the INSTALLED package');

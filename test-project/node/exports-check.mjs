// Every entry point of the published package must import (ESM).
import { readFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync(new URL('../node_modules/@wlindabla/file_uploader/package.json', import.meta.url), 'utf8'));
let bad = 0;
for (const key of Object.keys(pkg.exports)) {
    if (key === './package.json') continue;
    const name = key === '.' ? pkg.name : `${pkg.name}/${key.slice(2)}`;
    try {
        const mod = await import(name);
        console.log(`  ok    ${name} (${Object.keys(mod).length} exports)`);
    } catch (error) { bad++; console.log(`  FAIL  ${name}: ${error.message}`); }
}
process.exit(bad ? 1 : 0);

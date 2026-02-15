import { defineConfig } from 'tsup';

export default defineConfig({
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    dts: false, // On génère les types séparément avec tsc
    splitting: false,
    sourcemap: true,
    clean: true,
    treeshake: true,
    bundle:false,
    minify: false, // Pas de minification pour une lib
    keepNames: true,
    outExtension({ format }) {
        return {
            js: format === 'cjs' ? '.js' : '.js',
        };
    },
});
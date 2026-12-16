import { defineConfig } from 'tsup';

const entries = {
    'index': 'src/index.ts',
    'cache/index': 'src/cache/index.ts',
    'core/index': 'src/core/index.ts',
    'events/index': 'src/events/index.ts',
    'events/chunk/index': 'src/events/chunk/index.ts',
    'events/complete/index': 'src/events/complete/index.ts',
    'events/initialize/index': 'src/events/initialize/index.ts',
    'events/state/index': 'src/events/state/index.ts',
    'exceptions/index': 'src/exceptions/index.ts',
    'subscribers/index': 'src/subscribers/index.ts',
    'types/index': 'src/types/index.ts',
    'utils/index': 'src/utils/index.ts',
};

export default defineConfig([
    {
        entry: entries,
        format: ['esm'],
        dts: true,
        sourcemap: true,
        clean: true,
        bundle: true,      
        splitting: true,   
        treeshake: true,
        minify: false,
        target: 'esnext',
        outDir: 'dist/esm',   //dist/esm/
        tsconfig: './tsconfig.json',
        keepNames: true,
        esbuildOptions(options) {
            options.target = 'esnext';   // forcer esbuild directement
        },
        outExtension: () => ({ js: '.mjs' }),
    },
    {
        entry: entries,
        format: ['cjs'],
        dts: true,
        splitting: false,
        sourcemap: true,
        clean: false,          //false ici pour ne pas effacer dist/esm déjà généré
        treeshake: false,
        bundle: false,
        minify: false,
        target: 'esnext',
        outDir: 'dist/cjs',   //dist/cjs/
        tsconfig: './tsconfig.json',
        keepNames: true,
        esbuildOptions(options) {
            options.target = 'esnext';   // forcer esbuild directement
        },
        outExtension: () => ({ js: '.js' }),
    },
]);
import { defineConfig } from 'tsup';

export default defineConfig({
    entry: ['src/**/*.ts',],
    format: ['esm', 'cjs'],
    dts: true, 
    splitting: false,
    sourcemap: true,
    clean: true,
    treeshake: true,
    bundle:false,
    minify: false, 
    target: 'esnext',
    outDir: 'dist',
    tsconfig: './tsconfig.json',
    keepNames: true,
    outExtension({ format }) {
        return {
            js: format === 'cjs' ? '.js' : '.js',
        };
    },
});
// @ts-check
import { defineConfig } from 'astro/config';

import tailwindcss from '@tailwindcss/vite'
import wasm from 'vite-plugin-wasm'
// import topLevelAwait from 'vite-plugin-top-level-await'
// import unusedCode from 'vite-plugin-unused-code'

// https://astro.build/config
export default defineConfig({
    server: {
        headers: {
            'Cross-Origin-Opener-Policy': 'same-origin',
            'Cross-Origin-Embedder-Policy': 'require-corp',
        },
    },
    vite: {
        plugins: [
            tailwindcss(),
            wasm(),
            // topLevelAwait()
            // unusedCode({}),
        ],
        resolve: {
            alias: {
                '@': new URL('./src', import.meta.url).pathname,
            },
        },
        worker: {
            format: 'es',
            plugins: () => [
                wasm(),
                // topLevelAwait()
            ],
        },
        server: {
            headers: {
                'Cross-Origin-Opener-Policy': 'same-origin',
                'Cross-Origin-Embedder-Policy': 'require-corp',
            },
        },
        // optimizeDeps: {
        //     esbuildOptions: {
        //         treeShaking: true,
        //         splitting: true,
        //     },
        // },
        // build: {
        //     target: 'esnext',
        //     rollupOptions: {
        //         treeshake: {
        //             preset: 'smallest',
        //             moduleSideEffects: false,
        //         },
        //     },
        // },
    },
})
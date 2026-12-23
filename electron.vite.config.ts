import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: { build: { rollupOptions: { external: ['koffi'] } } },
  preload: {
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: {
    root: 'src/renderer',
    plugins: [react(), {
      // Hot reload needs an inline script, so the strict policy applies to builds only.
      name: 'csp-build-only', apply: 'serve',
      transformIndexHtml: (html: string) => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, ''),
    }],
    base: './',
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          audio: resolve('src/renderer/audio.html'),
          crosshair: resolve('src/renderer/crosshair.html'),
          overlay: resolve('src/renderer/overlay.html'),
        },
      },
    },
  },
});

import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: './', // GitHub Pages alt klasöründe çalışsın
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
        kvkk: resolve(import.meta.dirname, 'kvkk.html'),
        cerez: resolve(import.meta.dirname, 'cerez-politikasi.html'),
      },
    },
  },
});

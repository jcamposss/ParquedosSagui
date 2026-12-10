import { defineConfig } from 'vite';
// base relativa: o build funciona em qualquer hospedagem estática (ou subpasta)
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 2000, assetsInlineLimit: 0 },
});

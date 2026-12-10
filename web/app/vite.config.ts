import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@oxidezap/baileyrs', '@oxidezap/whatsapp-rust-bridge'] },
});

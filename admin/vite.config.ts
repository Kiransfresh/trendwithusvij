import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss()],
  build: { rollupOptions: { output: { manualChunks: { charts: ['recharts'] } } } },
  server: { port: 5174, strictPort: true, proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:4310' } },
});

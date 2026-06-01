import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Tell Vite's optimizer to pre-bundle noVNC so it resolves properly
  optimizeDeps: {
    include: ['@novnc/novnc/core/rfb'],
  },
  server: {
    proxy: {
      '/api': {
        target:       'http://localhost:3001',
        changeOrigin: true,
      },
      '/ws': {
        target:       'ws://localhost:3001',
        ws:           true,
        changeOrigin: true,
      },
    },
  },
});

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Same paths as the nginx gateway, so the app behaves alike in development and production.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api/identity': 'http://localhost:4001',
      '/api/commerce': 'http://localhost:8080',
      '/socket.io': { target: 'http://localhost:4002', ws: true },
    },
  },
  test: { include: ['src/**/*.test.ts'] },
});

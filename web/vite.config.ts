import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// Same paths as the nginx gateway, so the app behaves alike in development and production.
/**
 * The modules in src/lib hold shared state, such as the live connection. Swapping them into an open page would leave two
 * copies, with some screens listening to a connection that is not there, so the page is loaded again instead.
 */
const reloadForSharedCode: Plugin = {
  name: 'reload-for-shared-code',
  handleHotUpdate({ file, server }) {
    if (!file.includes('/src/lib/') || file.includes('.test.')) return;
    server.ws.send({ type: 'full-reload' });
    return [];
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), reloadForSharedCode],
  // The .env file of the whole project. Only names that start with VITE_ reach the browser.
  envDir: '..',
  server: {
    port: 5173,
    proxy: {
      '/api/identity': 'http://localhost:4001',
      '/api/commerce': 'http://localhost:8080',
      '/socket.io': { target: 'http://localhost:4002', ws: true },
    },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: 'src/test/setup.ts',
    // Tests must not use, or depend on, the key in the .env file.
    env: { VITE_GOOGLE_MAPS_KEY: '' },
    coverage: {
      reportOnFailure: true,
      // Every file counts, also those that no test touches; otherwise the total would look better than it is.
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/lib/types.ts'],
      reporter: [['text', { skipFull: false }], 'text-summary', 'html'],
    },
  },
});

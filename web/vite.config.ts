import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import hosting from '../firebase.json';

// `vite preview` serves the production build with the production security headers, so a policy mistake shows up locally.
const headers = Object.fromEntries(
  hosting.hosting.headers[0]!.headers.filter((h) => h.key !== 'Strict-Transport-Security').map((h) => [h.key, h.value]),
);

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Same-origin proxy in development so the httpOnly refresh cookie works without CORS.
    proxy: { '/api': 'http://localhost:4000' },
  },
  preview: { port: 4173, headers },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
  },
});

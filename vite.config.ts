import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Proxy /api to Django so the browser sees a SINGLE origin.
    // This is what makes session cookies first-party and CSRF tokens work,
    // and it removes the need for CORS config entirely in development.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: false, // keep Host header so Django's CSRF check passes
      },
      // Django serves uploaded files (profile pictures, medical records) from here
      '/media': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    // Disabled: nginx serves dist/ verbatim, so a sourcemap here means anyone
    // can download it and reconstruct the original TS/JSX source. Re-enable
    // only once maps are uploaded privately to an error tracker instead of
    // being shipped alongside the bundle.
    sourcemap: false,
  },
});

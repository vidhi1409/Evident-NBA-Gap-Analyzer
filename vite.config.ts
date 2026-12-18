import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

declare const process: { env: Record<string, string | undefined> };

// In development /api is proxied to the FastAPI backend, so the browser uses one origin.
// For production set VITE_API_URL to the deployed backend origin (see .env.example).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': { target: process.env.EVIDENT_API_TARGET ?? 'http://127.0.0.1:8000', changeOrigin: true },
    },
  },
  preview: { host: '127.0.0.1', port: 4173 },
});

// Purpose: Vite config for the React front end. In development, /api requests are proxied to the
// Express server so the browser talks to one origin and no CORS setup is needed.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API_TARGET = process.env.API_URL || 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Why: Listen on the LAN too so a tablet or phone at the counter can open the till.
    host: true,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
    },
  },
});

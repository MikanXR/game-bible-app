import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { localBackend } from './localBackend';

// In `npm run dev`, the app talks to the repo on disk through the local backend
// (reads files, runs git for history and commits). In production it talks to
// GitHub through the Cloudflare Worker in /worker.
// `npm run build:demo` builds a self-contained demo (sample bible, saves kept in the browser) into
// dist-demo/, with relative paths so it can be hosted anywhere.
export default defineConfig(({ mode }) => ({
  plugins: [react(), localBackend()],
  base: mode === 'demo' ? './' : '/',
  build: mode === 'demo' ? { outDir: 'dist-demo', sourcemap: false } : { outDir: 'dist', sourcemap: true },
  server: { port: 5173 },
}));

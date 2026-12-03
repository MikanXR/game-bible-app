import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { localBackend } from './localBackend';

// In `npm run dev`, the app talks to the repo on disk through the local backend
// (reads files, runs git for history and commits). In production it talks to
// GitHub through the Cloudflare Worker in /worker.
export default defineConfig({
  plugins: [react(), localBackend()],
  build: { outDir: 'dist', sourcemap: true },
  server: { port: 5173 },
});

import { defineConfig } from 'vite';

export default defineConfig({
  // Bind IPv4 explicitly — the harness always dials 127.0.0.1.
  // HMR is disabled when a tool owns the server (CK_NO_HMR=1): a file saved by a
  // concurrently-working agent would otherwise reload the page mid-capture and
  // every subsequent page.evaluate fails with "Execution context was destroyed".
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    hmr: process.env.CK_NO_HMR ? false : undefined,
  },
  preview: { host: '127.0.0.1' },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 4096 },
});

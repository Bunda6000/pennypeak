import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import swc from 'unplugin-swc';
import { deviceAliases, wasmModule } from './vite.device.plugins.js';

/**
 * Builds the on-device API (src/device/worker.ts) into the web app's public folder, where the
 * app starts it as a web worker (docs/adr/060-storage-modes.md). `pnpm build:device`.
 */
export default defineConfig({
  plugins: [
    deviceAliases(),
    wasmModule(),
    // SWC keeps decorator metadata, which NestJS dependency injection needs.
    swc.vite({ module: { type: 'es6' }, exclude: [/node_modules/] }),
  ],
  resolve: {
    alias: [
      // Nest and its helpers ask for Node's built-in modules; the browser has none of them.
      { find: /^node:buffer$/, replacement: 'buffer/' },
      {
        find: /^(node:)?crypto$/,
        replacement: fileURLToPath(new URL('./src/device/node/crypto.ts', import.meta.url)),
      },
      {
        find: /^(node:)?stream$/,
        replacement: fileURLToPath(new URL('./src/device/node/stream.ts', import.meta.url)),
      },
      {
        find: /^(node:)?perf_hooks$/,
        replacement: fileURLToPath(new URL('./src/device/node/perf_hooks.ts', import.meta.url)),
      },
      {
        find: /^(node:)?os$/,
        replacement: fileURLToPath(new URL('./src/device/node/os.ts', import.meta.url)),
      },
      { find: /^(node:)?path$/, replacement: 'path-browserify' },
      { find: /^(node:)?util$/, replacement: 'util/' },
      { find: /^(node:)?events$/, replacement: 'events/' },
    ],
  },
  // The worker is served from /device/ and finds its database files next to itself.
  base: '/device/',
  esbuild: false,
  build: {
    target: 'es2022',
    outDir: '../web/public/device',
    emptyOutDir: true,
    minify: !process.env.DEVICE_DEBUG,
    sourcemap: false,
    // The database engine and its files are big; keep them as separate files the browser can cache.
    assetsInlineLimit: 0,
    rollupOptions: {
      input: 'src/device/worker.ts',
      preserveEntrySignatures: false,
      output: {
        format: 'es',
        entryFileNames: 'worker.js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  define: { 'process.env.NODE_ENV': '"production"' },
});

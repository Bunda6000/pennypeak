import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { deviceAliases, wasmModule } from './vite.device.plugins.js';

// The device engine tests run the on-device build of the API (PGlite, no server) in Node.
export default defineConfig({
  plugins: [deviceAliases(), wasmModule({ node: true }), swc.vite({ module: { type: 'es6' } })],
  test: { include: ['src/**/*.device.spec.ts'], testTimeout: 60_000, hookTimeout: 120_000 },
});

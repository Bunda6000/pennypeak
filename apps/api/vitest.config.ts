import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC keeps decorator metadata, which NestJS dependency injection needs.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.spec.ts'],
    // These run the on-device build of the API and have their own config.
    exclude: ['src/**/*.device.spec.ts', 'node_modules/**'],
    env: {
      JWT_SECRET: 'test-only-secret-that-is-at-least-32-characters-long',
      // The end-to-end tests make many sign-ups from one address; the guard's own spec turns it back on.
      DISABLE_REQUEST_RATE_LIMIT: '1',
    },
  },
});

// The API code was written for Node. These few globals let it start inside a worker; nothing here
// reads real environment variables, so no secret or setting can leak into a device.
import { Buffer } from 'buffer';

const g = globalThis as Record<string, unknown>;
g.Buffer ??= Buffer;
g.global ??= globalThis;
g.process ??= {
  env: {},
  versions: {},
  platform: 'browser',
  cwd: () => '/',
  nextTick: (fn: () => void) => queueMicrotask(fn),
  emitWarning: () => undefined,
  on: () => undefined,
  off: () => undefined,
  once: () => undefined,
};

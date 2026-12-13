/// <reference types="vite/client" />
import './shims.js';
import type { BackupFile, BackupMode } from '@pennypeak/shared';
import { DeviceEngine, type Migration } from './engine.js';
import type { DeviceRequest } from './dispatcher.js';

/**
 * The worker the web app talks to (docs/adr/060-storage-modes.md). It owns the on-device
 * database, so heavy work (the forecast, importing a spreadsheet) never freezes the screen.
 *
 * Messages in:  { id, op: 'request' | 'export' | 'import' | 'wipe', ... }
 * Messages out: { id, ok: true, result } | { id, ok: false, error }, and once at the start
 *               { type: 'ready' } or { type: 'failed', error }.
 */
interface Scope {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: Message }) => void) | null;
}
declare const self: Scope;

type Message =
  | { id: number; op: 'request'; request: DeviceRequest }
  | { id: number; op: 'export' }
  | { id: number; op: 'import'; file: BackupFile; mode?: BackupMode }
  | { id: number; op: 'wipe' };

// Every migration file the server has; the engine runs the ones this device has not run yet.
const files = import.meta.glob('../../prisma/migrations/*/migration.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const migrations: Migration[] = Object.entries(files).map(([path, sql]) => ({
  name: path.split('/').at(-2) ?? path,
  sql,
}));

const engine = DeviceEngine.start({ dataDir: 'idb://pennypeak', migrations });

engine.then(
  () => self.postMessage({ type: 'ready' }),
  (error: unknown) => self.postMessage({ type: 'failed', error: describe(error) }),
);

self.onmessage = async ({ data }) => {
  try {
    const device = await engine;
    let result: unknown;
    switch (data.op) {
      case 'request':
        result = await device.handle(data.request);
        break;
      case 'export':
        result = await device.exportBackup();
        break;
      case 'import':
        result = await device.importBackup(data.file, data.mode);
        break;
      case 'wipe':
        await device.wipe();
        result = null;
        break;
    }
    self.postMessage({ id: data.id, ok: true, result });
  } catch (error) {
    self.postMessage({ id: data.id, ok: false, error: describe(error) });
  }
};

function describe(error: unknown): string {
  return error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
}

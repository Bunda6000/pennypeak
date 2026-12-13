import type { BackupFile, BackupImportResponse, BackupMode } from '@pennypeak/shared';
import { ApiError } from '../api/client';

/**
 * The web app's side of the on-device API (docs/adr/060-storage-modes.md). The API runs in a web
 * worker (`public/device/worker.js`, built by `pnpm build:device`); this module sends it requests
 * and gives back answers shaped like the server's, so no screen needs to know where its data is.
 */
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

const START_TIMEOUT_MS = 120_000;
const WORKER_URL = '/device/worker.js';

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let counter = 0;
const pending = new Map<number, Pending>();

export class DeviceUnavailableError extends Error {}

function start(): Promise<void> {
  if (ready) return ready;
  ready = new Promise<void>((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      reject(new DeviceUnavailableError('This browser cannot keep data on the device.'));
      return;
    }
    const timer = setTimeout(
      () => reject(new DeviceUnavailableError('Starting the on-device data took too long.')),
      START_TIMEOUT_MS,
    );
    const created = new Worker(WORKER_URL, { type: 'module' });
    worker = created;
    created.onerror = (event) => {
      clearTimeout(timer);
      reject(new DeviceUnavailableError(event.message || 'The on-device data could not start.'));
    };
    created.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        id?: number;
        ok?: boolean;
        result?: unknown;
        error?: string;
      };
      if (data.type === 'ready') {
        clearTimeout(timer);
        // Asks the browser not to clear this database when the phone is short of space.
        void navigator.storage?.persist?.();
        resolve();
        return;
      }
      if (data.type === 'failed') {
        clearTimeout(timer);
        reject(new DeviceUnavailableError(data.error ?? 'The on-device data could not start.'));
        return;
      }
      if (data.id === undefined) return;
      const call = pending.get(data.id);
      if (!call) return;
      pending.delete(data.id);
      if (data.ok) call.resolve(data.result);
      else call.reject(new Error(data.error ?? 'The on-device data failed.'));
    };
  });
  // A failed start can be tried again (the person taps "Try again").
  ready.catch(() => {
    worker?.terminate();
    worker = null;
    ready = null;
  });
  return ready;
}

async function call<T>(message: Record<string, unknown>): Promise<T> {
  await start();
  return new Promise<T>((resolve, reject) => {
    const id = ++counter;
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
    worker?.postMessage({ id, ...message });
  });
}

/** Opens the on-device database (creating it the first time). Rejects when the device cannot. */
export function openDevice(): Promise<void> {
  return start();
}

export interface DeviceAnswer {
  status: number;
  body: unknown;
}

export async function deviceHttp(
  method: string,
  path: string,
  body?: unknown,
): Promise<DeviceAnswer> {
  let file: { name: string; bytes: Uint8Array } | undefined;
  let payload = body;
  if (body instanceof FormData) {
    const upload = body.get('file');
    if (upload instanceof File) {
      file = { name: upload.name, bytes: new Uint8Array(await upload.arrayBuffer()) };
    }
    payload = undefined;
  }
  return call<DeviceAnswer>({
    op: 'request',
    request: {
      method,
      path,
      ...(payload !== undefined ? { body: payload } : {}),
      ...(file ? { file } : {}),
    },
  });
}

/** Like the server: success gives the body (null for 204), a failure throws an ApiError. */
export async function deviceRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const answer = await deviceHttp(method, path, body);
  if (answer.status >= 200 && answer.status < 300) return answer.body as T;
  const error = (
    answer.body as {
      error?: { code?: string; message?: string; details?: Record<string, string> };
    } | null
  )?.error;
  throw new ApiError(
    answer.status,
    error?.code ?? `HTTP_${answer.status}`,
    error?.message ?? 'Something went wrong. Please try again.',
    error?.details,
  );
}

export function deviceExport(): Promise<BackupFile> {
  return call<BackupFile>({ op: 'export' });
}

export async function deviceImport(
  file: BackupFile,
  mode: BackupMode = 'restore',
): Promise<BackupImportResponse> {
  try {
    return await call<BackupImportResponse>({ op: 'import', file, mode });
  } catch (error) {
    // The worker sends errors as text; the one that matters is "this device already has data".
    const text = error instanceof Error ? error.message : '';
    if (/already has data/i.test(text)) {
      throw new ApiError(409, 'CONFLICT', 'This device already has PennyPeak data.');
    }
    throw error;
  }
}

/** Erases everything PennyPeak keeps on this device. */
export async function deviceWipe(): Promise<void> {
  await call<null>({ op: 'wipe' });
}

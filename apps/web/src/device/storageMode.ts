import { offlineDownloader } from './offlineDownload';

/**
 * Where a person's data lives (docs/adr/060-storage-modes.md): the PennyPeak cloud (a server and
 * an account) or this device (a private database inside the browser, no account). It is a fact
 * about this device, so it is remembered here and not on the server. Everyone who chose nothing
 * is in the cloud, which is how PennyPeak always worked.
 */
export type StorageMode = 'cloud' | 'device';

export const STORAGE_MODE_KEY = 'pennypeak.storage';

export function getStorageMode(): StorageMode {
  try {
    return window.localStorage.getItem(STORAGE_MODE_KEY) === 'device' ? 'device' : 'cloud';
  } catch {
    return 'cloud';
  }
}

export function setStorageMode(mode: StorageMode): void {
  try {
    if (mode === 'device') window.localStorage.setItem(STORAGE_MODE_KEY, 'device');
    else window.localStorage.removeItem(STORAGE_MODE_KEY);
  } catch {
    // Storage blocked (private mode): the choice lasts until the page closes at most.
  }
  offlineDownloader().apply(mode);
}

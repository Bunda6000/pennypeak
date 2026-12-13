import { useSyncExternalStore } from 'react';
import { getLanguage } from '../i18n/language';
import {
  ocrLanguages,
  readerExtras,
  rememberReaderLoaded,
} from '../features/smartimport/readerAssets';
import type { StorageMode } from './storageMode';

/**
 * The offline copy of the app for people who keep their data on their device
 * (docs/adr/061-offline-app-shell.md). The service worker does the downloading; this decides when
 * it may start (the person's choice about Wi-Fi), and keeps the progress for the screens.
 *
 * "Only on Wi-Fi" can only be as good as the browser: Chrome on Android says whether the
 * connection is mobile data, Safari and Firefox do not say. When the browser cannot tell, nothing
 * starts by itself and the person is asked to tap Download when they are on Wi-Fi.
 */
export type DownloadPref = 'wifi' | 'any' | 'manual';
export const DOWNLOAD_PREF_KEY = 'pennypeak.offlineDownload';

export function getDownloadPref(): DownloadPref {
  try {
    const stored = window.localStorage.getItem(DOWNLOAD_PREF_KEY);
    return stored === 'any' || stored === 'manual' ? stored : 'wifi';
  } catch {
    return 'wifi';
  }
}

function storePref(pref: DownloadPref): void {
  try {
    window.localStorage.setItem(DOWNLOAD_PREF_KEY, pref);
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
}

/** 'fine': not mobile data, or not something the browser reports. */
export type Link = 'fine' | 'metered' | 'unknown';

type Connection = {
  type?: string;
  saveData?: boolean;
  addEventListener?: (type: 'change', listener: () => void) => void;
};
type NavigatorLike = {
  serviceWorker?: ServiceWorkerContainer;
  connection?: Connection;
};

export function linkOf(connection: Connection | undefined): Link {
  if (!connection) return 'unknown';
  if (connection.saveData || connection.type === 'cellular') return 'metered';
  return 'fine';
}

/** Why a download is not starting by itself, or null when it may start. */
export function holdReason(
  pref: DownloadPref,
  link: Link,
): 'manual' | 'metered' | 'unknown' | null {
  if (pref === 'any') return null;
  if (pref === 'manual') return 'manual';
  if (link === 'fine') return null;
  return link;
}

export type OfflinePhase = 'idle' | 'downloading' | 'ready' | 'failed';
export type OfflineSnapshot = {
  /** False where there is no service worker (development, private windows): nothing is shown. */
  supported: boolean;
  phase: OfflinePhase;
  done: number;
  total: number;
  /** Size of a full download, from the build's file list; null until known. */
  size: number | null;
  pref: DownloadPref;
  link: Link;
  dismissed: boolean;
};

type OfflineManifest = {
  files: { url?: string; size: number }[];
  extras?: { url: string; size: number }[];
};

export class OfflineDownloader {
  private snapshot: OfflineSnapshot;
  private readonly listeners = new Set<() => void>();
  private getMode: () => StorageMode = () => 'cloud';
  private started = false;
  /** Whether the copy being downloaded includes the bill reader, so scanning works offline. */
  private withReader = false;

  constructor(
    private readonly nav: NavigatorLike | undefined = typeof navigator === 'undefined'
      ? undefined
      : (navigator as unknown as NavigatorLike),
    private readonly enabled: boolean = import.meta.env.PROD,
    private readonly loadManifest: () => Promise<OfflineManifest> = () =>
      fetch('/offline-manifest.json').then((r) => r.json()),
    /** Optional files of the offline copy this person needs (bill reader engine and languages). */
    private readonly readerFiles: () => Promise<string[]> = () =>
      readerExtras(ocrLanguages(getLanguage())),
  ) {
    this.snapshot = {
      supported: Boolean(enabled && nav && 'serviceWorker' in nav),
      phase: 'idle',
      done: 0,
      total: 0,
      size: null,
      pref: getDownloadPref(),
      link: linkOf(nav?.connection),
      dismissed: false,
    };
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly get = () => this.snapshot;

  private set(patch: Partial<OfflineSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private async post(type: string, extras?: string[]) {
    if (!this.snapshot.supported || !this.nav?.serviceWorker) return;
    try {
      const registration = await this.nav.serviceWorker.ready;
      registration.active?.postMessage(extras ? { type, extras } : { type });
    } catch {
      // No worker: the app just needs a network, as before.
    }
  }

  /** Call once when the app starts: listens to the worker and starts the download if allowed. */
  start(getMode: () => StorageMode) {
    this.getMode = getMode;
    if (this.started || !this.snapshot.supported || !this.nav?.serviceWorker) return;
    this.started = true;
    this.nav.serviceWorker.addEventListener('message', (event: MessageEvent) => {
      const data = event.data as
        { type?: string; state?: string; done?: number; total?: number } | undefined;
      if (data?.type !== 'offline-shell:state') return;
      // The copy is complete and holds the reader: a bill can be read with no connection.
      if (data.state === 'ready' && this.withReader) rememberReaderLoaded();
      this.set({
        phase: (data.state as OfflinePhase) ?? 'idle',
        done: data.done ?? 0,
        total: data.total ?? 0,
      });
    });
    this.nav.connection?.addEventListener?.('change', () => {
      this.set({ link: linkOf(this.nav?.connection) });
      this.apply();
    });
    if (getMode() === 'device') {
      void this.post('offline-shell:status');
      void this.ensureSize();
    }
    this.apply();
  }

  async ensureSize() {
    if (this.snapshot.size !== null) return;
    try {
      const manifest = await this.loadManifest();
      const wanted = new Set(await this.readerFiles());
      const extras = (manifest.extras ?? []).filter((file) => wanted.has(file.url));
      const sum = (list: { size: number }[]) => list.reduce((total, file) => total + file.size, 0);
      this.set({ size: sum(manifest.files) + sum(extras) });
    } catch {
      // Unknown size: the screens say so without a number.
    }
  }

  /** Starts the download when the person's choice allows it right now. */
  apply(mode: StorageMode = this.getMode()) {
    if (!this.snapshot.supported) return;
    if (mode !== 'device') {
      this.set({ phase: 'idle', done: 0, total: 0, dismissed: false });
      void this.post('offline-shell:off');
      return;
    }
    void this.ensureSize();
    if (this.snapshot.phase === 'downloading') return;
    if (holdReason(this.snapshot.pref, this.snapshot.link) === null) void this.turnOn();
    else void this.post('offline-shell:status');
  }

  /** Asks the worker to keep the app, and the bill reader this person's browser and language need. */
  private async turnOn() {
    let extras: string[] = [];
    try {
      extras = await this.readerFiles();
    } catch {
      // The reader files are an extra: without them the app still works offline.
    }
    this.withReader = extras.length > 0;
    await this.post('offline-shell:on', extras);
  }

  /** The person tapped Download (or Try again): goes ahead whatever the choice says. */
  downloadNow() {
    this.set({ dismissed: false });
    void this.turnOn();
  }

  setPref(pref: DownloadPref) {
    storePref(pref);
    this.set({ pref });
    if (this.getMode() === 'device') this.apply();
  }

  dismiss() {
    this.set({ dismissed: true });
  }
}

let shared: OfflineDownloader | undefined;
export function offlineDownloader(): OfflineDownloader {
  shared ??= new OfflineDownloader();
  return shared;
}

/** Swaps the shared downloader, so tests can drive the screens with a fake worker. */
export function replaceOfflineDownloader(next: OfflineDownloader | undefined): void {
  shared = next;
}

export function useOfflineDownload() {
  const downloader = offlineDownloader();
  const snapshot = useSyncExternalStore(downloader.subscribe, downloader.get);
  return {
    ...snapshot,
    hold: holdReason(snapshot.pref, snapshot.link),
    percent:
      snapshot.total > 0 ? Math.min(100, Math.round((snapshot.done / snapshot.total) * 100)) : 0,
    setPref: (pref: DownloadPref) => downloader.setPref(pref),
    downloadNow: () => downloader.downloadNow(),
    dismiss: () => downloader.dismiss(),
  };
}

export function formatMegabytes(bytes: number): string {
  return bytes < 1_000_000 ? '< 1 MB' : `${Math.round(bytes / 1_000_000)} MB`;
}

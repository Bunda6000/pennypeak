import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DOWNLOAD_PREF_KEY,
  type DownloadPref,
  getDownloadPref,
  holdReason,
  linkOf,
  OfflineDownloader,
} from './offlineDownload';

afterEach(() => window.localStorage.clear());

type Fake = ReturnType<typeof fakeBrowser>;
function fakeBrowser(connection?: { type?: string; saveData?: boolean }) {
  const posted: string[] = [];
  const listeners: ((event: MessageEvent) => void)[] = [];
  const nav = {
    serviceWorker: {
      ready: Promise.resolve({
        active: { postMessage: (m: { type: string }) => posted.push(m.type) },
      }),
      addEventListener: (_: string, listener: (event: MessageEvent) => void) =>
        listeners.push(listener),
    },
    connection,
  } as unknown as ConstructorParameters<typeof OfflineDownloader>[0];
  const tell = (data: object) => listeners.forEach((l) => l({ data } as MessageEvent));
  return { nav, posted, tell };
}

async function started(fake: Fake, mode: 'device' | 'cloud', pref?: DownloadPref) {
  if (pref) window.localStorage.setItem(DOWNLOAD_PREF_KEY, pref);
  const downloader = new OfflineDownloader(fake.nav, true, async () => ({
    files: [{ size: 20_000_000 }, { size: 6_000_000 }],
  }));
  downloader.start(() => mode);
  await vi.waitFor(() => expect(fake.posted.length).toBeGreaterThan(0));
  await Promise.resolve();
  return downloader;
}

describe('when a download may start', () => {
  it('knows mobile data and data saver from a plain connection', () => {
    expect(linkOf({ type: 'cellular' })).toBe('metered');
    expect(linkOf({ saveData: true })).toBe('metered');
    expect(linkOf({ type: 'wifi' })).toBe('fine');
    expect(linkOf({})).toBe('fine');
    expect(linkOf(undefined)).toBe('unknown');
  });

  it('follows the choice', () => {
    expect(holdReason('any', 'metered')).toBeNull();
    expect(holdReason('manual', 'fine')).toBe('manual');
    expect(holdReason('wifi', 'fine')).toBeNull();
    expect(holdReason('wifi', 'metered')).toBe('metered');
    expect(holdReason('wifi', 'unknown')).toBe('unknown');
  });

  it('defaults to Wi-Fi only', () => {
    expect(getDownloadPref()).toBe('wifi');
  });
});

describe('the downloader', () => {
  it('starts by itself on Wi-Fi', async () => {
    const fake = fakeBrowser({ type: 'wifi' });
    await started(fake, 'device');
    expect(fake.posted).toContain('offline-shell:on');
  });

  it('waits on mobile data and does not start', async () => {
    const fake = fakeBrowser({ type: 'cellular' });
    const downloader = await started(fake, 'device');
    expect(fake.posted).not.toContain('offline-shell:on');
    expect(holdReason(downloader.get().pref, downloader.get().link)).toBe('metered');
  });

  it('waits when the browser cannot tell, and starts on a tap', async () => {
    const fake = fakeBrowser(undefined);
    const downloader = await started(fake, 'device');
    expect(fake.posted).not.toContain('offline-shell:on');
    downloader.downloadNow();
    await vi.waitFor(() => expect(fake.posted).toContain('offline-shell:on'));
  });

  it('starts on mobile data when the person said any connection', async () => {
    const fake = fakeBrowser({ type: 'cellular' });
    await started(fake, 'device', 'any');
    expect(fake.posted).toContain('offline-shell:on');
  });

  it('never starts by itself when the person wants to tap Download', async () => {
    const fake = fakeBrowser({ type: 'wifi' });
    await started(fake, 'device', 'manual');
    expect(fake.posted).not.toContain('offline-shell:on');
  });

  it('starts when the choice is changed to one that allows it, and remembers the choice', async () => {
    const fake = fakeBrowser({ type: 'cellular' });
    const downloader = await started(fake, 'device');
    downloader.setPref('any');
    await vi.waitFor(() => expect(fake.posted).toContain('offline-shell:on'));
    expect(window.localStorage.getItem(DOWNLOAD_PREF_KEY)).toBe('any');
  });

  it('follows the worker’s progress, and the size of the download', async () => {
    const fake = fakeBrowser({ type: 'wifi' });
    const downloader = await started(fake, 'device');
    fake.tell({
      type: 'offline-shell:state',
      state: 'downloading',
      done: 5_000_000,
      total: 20_000_000,
    });
    expect(downloader.get()).toMatchObject({
      phase: 'downloading',
      done: 5_000_000,
      total: 20_000_000,
    });
    await vi.waitFor(() => expect(downloader.get().size).toBe(26_000_000));
    fake.tell({ type: 'offline-shell:state', state: 'ready', done: 20_000_000, total: 20_000_000 });
    expect(downloader.get().phase).toBe('ready');
    fake.tell({ type: 'something-else', state: 'failed' });
    expect(downloader.get().phase).toBe('ready');
  });

  it('removes the copy in cloud mode and never downloads', async () => {
    const fake = fakeBrowser({ type: 'wifi' });
    await started(fake, 'cloud');
    expect(fake.posted).toContain('offline-shell:off');
    expect(fake.posted).not.toContain('offline-shell:on');
  });

  it('does nothing where there is no service worker', () => {
    const downloader = new OfflineDownloader({} as never, true);
    downloader.start(() => 'device');
    expect(downloader.get().supported).toBe(false);
  });
});

import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { OfflineDownloader, replaceOfflineDownloader } from '../device/offlineDownload';
import { OfflineDownloadBanner, OfflineSection } from './OfflineDownloadUi';

afterEach(() => {
  cleanup();
  replaceOfflineDownloader(undefined);
  window.localStorage.clear();
});

function setup(connection?: { type?: string }) {
  const posted: string[] = [];
  const listeners: ((event: MessageEvent) => void)[] = [];
  const nav = {
    serviceWorker: {
      ready: Promise.resolve({
        active: { postMessage: (m: { type: string }) => posted.push(m.type) },
      }),
      addEventListener: (_: string, l: (event: MessageEvent) => void) => listeners.push(l),
    },
    connection,
  };
  const downloader = new OfflineDownloader(nav as never, true, async () => ({
    files: [{ size: 26_000_000 }],
  }));
  downloader.start(() => 'device');
  replaceOfflineDownloader(downloader);
  const tell = (data: object) =>
    act(() =>
      listeners.forEach((l) =>
        l({ data: { type: 'offline-shell:state', ...data } } as MessageEvent),
      ),
    );
  return { posted, tell };
}

describe('offline download banner', () => {
  it('shows a progress bar and the percentage while downloading', () => {
    const { tell } = setup({ type: 'wifi' });
    tell({ state: 'downloading', done: 13_000_000, total: 26_000_000 });
    render(<OfflineDownloadBanner deviceMode />);
    expect(screen.getByText(/ready to use offline… 50%/)).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
    expect(screen.getByText('Downloaded 13 MB of 26 MB')).toBeTruthy();
  });

  it('waits for Wi-Fi on mobile data, and downloads on request', async () => {
    const { posted } = setup({ type: 'cellular' });
    render(<OfflineDownloadBanner deviceMode />);
    expect(screen.getByText(/Waiting for Wi-Fi/)).toBeTruthy();
    expect(posted).not.toContain('offline-shell:on');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Download' }));
    await Promise.resolve();
    expect(posted).toContain('offline-shell:on');
  });

  it('asks the person to tap when the browser cannot tell Wi-Fi from mobile data', () => {
    setup(undefined);
    render(<OfflineDownloadBanner deviceMode />);
    expect(screen.getByText(/can't tell Wi-Fi from mobile data/)).toBeTruthy();
  });

  it('can be put away for now, and is gone once the copy is ready', async () => {
    const { tell } = setup({ type: 'cellular' });
    render(<OfflineDownloadBanner deviceMode />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    replaceOfflineDownloader(undefined);
    setup({ type: 'wifi' }).tell({ state: 'ready', done: 0, total: 0 });
    render(<OfflineDownloadBanner deviceMode />);
    expect(screen.queryByRole('status')).toBeNull();
    void tell;
  });

  it('is not shown to people whose data is in the cloud', () => {
    setup({ type: 'cellular' });
    render(<OfflineDownloadBanner deviceMode={false} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('offers a retry when the download stopped', () => {
    const { tell } = setup({ type: 'wifi' });
    tell({ state: 'failed', done: 1, total: 2 });
    render(<OfflineDownloadBanner deviceMode />);
    expect(screen.getByText('The offline download stopped.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('offline settings', () => {
  it('shows the three choices with Wi-Fi only picked, and changes it', async () => {
    setup({ type: 'wifi' });
    render(<OfflineSection />);
    const wifi = screen.getByRole('radio', { name: 'Only on Wi-Fi' }) as HTMLInputElement;
    expect(wifi.checked).toBe(true);
    await userEvent.setup().click(screen.getByRole('radio', { name: /Only when I tap Download/ }));
    expect(window.localStorage.getItem('pennypeak.offlineDownload')).toBe('manual');
  });

  it('says when the copy is ready', () => {
    const { tell } = setup({ type: 'wifi' });
    tell({ state: 'ready', done: 0, total: 0 });
    render(<OfflineSection />);
    expect(screen.getByText('Ready. PennyPeak opens without internet.')).toBeTruthy();
  });
});

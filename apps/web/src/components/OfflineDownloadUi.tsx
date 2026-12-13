import { useId } from 'react';
import { type DownloadPref, formatMegabytes, useOfflineDownload } from '../device/offlineDownload';
import { useT } from '../i18n/translate';

/** A progress bar for the offline download (a number of bytes out of a total). */
export function DownloadBar({ percent }: { percent: number }) {
  const { t } = useT();
  return (
    <div
      role="progressbar"
      aria-label={t('offline.progressLabel')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="h-2 w-full overflow-hidden rounded-full bg-gray-200"
    >
      <div
        className="h-full rounded-full bg-emerald-700 transition-[width] duration-300"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

const CHOICES: {
  value: DownloadPref;
  label: 'offline.choice.wifi' | 'offline.choice.any' | 'offline.choice.manual';
}[] = [
  { value: 'wifi', label: 'offline.choice.wifi' },
  { value: 'any', label: 'offline.choice.any' },
  { value: 'manual', label: 'offline.choice.manual' },
];

/** When the offline copy may be downloaded: only on Wi-Fi (the default), any connection, or by hand. */
export function DownloadChoice() {
  const { t } = useT();
  const { pref, setPref, link } = useOfflineDownload();
  const name = useId();
  return (
    <fieldset className="text-sm">
      <legend className="font-medium text-gray-800">{t('offline.choiceTitle')}</legend>
      <div className="mt-2 flex flex-col gap-2">
        {CHOICES.map((choice) => (
          <label key={choice.value} className="flex items-start gap-3 text-gray-800">
            <input
              type="radio"
              name={name}
              checked={pref === choice.value}
              onChange={() => setPref(choice.value)}
              className="mt-0.5 size-5 shrink-0 accent-emerald-700"
            />
            {t(choice.label)}
          </label>
        ))}
      </div>
      {pref === 'wifi' && link === 'unknown' && (
        <p className="mt-2 text-xs text-gray-600">{t('offline.cannotTell')}</p>
      )}
    </fieldset>
  );
}

/**
 * One line about the offline copy, with what the person can do about it. Used in Settings; the
 * banner below says the same while a download is running or waiting.
 */
export function OfflineStatus() {
  const { t } = useT();
  const offline = useOfflineDownload();
  const size = offline.size === null ? t('offline.sizeUnknown') : formatMegabytes(offline.size);
  if (offline.phase === 'ready')
    return <p className="text-sm text-gray-700">{t('offline.ready')}</p>;
  if (offline.phase === 'downloading') {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-gray-700">
          {t('offline.downloading', {
            done: formatMegabytes(offline.done),
            total: formatMegabytes(offline.total),
          })}
        </p>
        <DownloadBar percent={offline.percent} />
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-gray-700">
        {offline.phase === 'failed' ? t('offline.failed') : t('offline.notYet', { size })}
      </p>
      <button
        type="button"
        onClick={offline.downloadNow}
        className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm font-medium text-gray-900 hover:bg-gray-50"
      >
        {offline.phase === 'failed' ? t('offline.retry') : t('offline.download')}
      </button>
    </div>
  );
}

/** The "Use PennyPeak without internet" block of Settings, for people with data on this device. */
export function OfflineSection() {
  const { t } = useT();
  const { supported, size } = useOfflineDownload();
  if (!supported) return null;
  return (
    <div className="mt-6 flex max-w-sm flex-col gap-3">
      <h3 className="text-sm font-medium text-gray-800">{t('offline.title')}</h3>
      <p className="text-sm text-gray-600">
        {t('offline.text', {
          size: size === null ? t('offline.sizeUnknown') : formatMegabytes(size),
        })}
      </p>
      <OfflineStatus />
      <DownloadChoice />
    </div>
  );
}

/**
 * A strip under the page top while the offline copy downloads, waits for Wi-Fi or has failed.
 * It goes away when the copy is ready, and "Not now" hides it until the next visit.
 */
export function OfflineDownloadBanner({ deviceMode }: { deviceMode: boolean }) {
  const { t } = useT();
  const offline = useOfflineDownload();
  if (!deviceMode || !offline.supported || offline.phase === 'ready' || offline.dismissed)
    return null;
  const size = offline.size === null ? t('offline.sizeUnknown') : formatMegabytes(offline.size);

  const box = 'bg-sky-50 px-4 py-2 text-sm text-sky-900';
  const button =
    'min-h-11 rounded-lg border border-sky-300 bg-white px-3 text-sm font-medium text-sky-900 hover:bg-sky-100';

  if (offline.phase === 'downloading' || (offline.phase === 'idle' && offline.hold === null)) {
    return (
      <div role="status" className={box}>
        <p>{t('offline.banner.downloading', { percent: String(offline.percent) })}</p>
        <div className="mt-1 max-w-md">
          <DownloadBar percent={offline.percent} />
        </div>
        {offline.phase === 'downloading' && offline.total > 0 && (
          <p className="mt-1 text-xs text-sky-800">
            {t('offline.downloading', {
              done: formatMegabytes(offline.done),
              total: formatMegabytes(offline.total),
            })}
          </p>
        )}
      </div>
    );
  }

  const text =
    offline.phase === 'failed'
      ? t('offline.banner.failed')
      : t(`offline.banner.${offline.hold ?? 'manual'}` as const, { size });
  return (
    <div role="status" className={`${box} flex flex-wrap items-center gap-2`}>
      <p className="min-w-0 flex-1">{text}</p>
      <button type="button" onClick={offline.downloadNow} className={button}>
        {offline.phase === 'failed' ? t('offline.retry') : t('offline.download')}
      </button>
      {offline.phase !== 'failed' && (
        <button type="button" onClick={offline.dismiss} className={button}>
          {t('offline.dismiss')}
        </button>
      )}
    </div>
  );
}

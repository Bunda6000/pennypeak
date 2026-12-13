import { type BackupFile } from '@pennypeak/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, cloudApi } from '../../api/client';
import { errorText } from '../../api/errorMessage';
import { OfflineSection } from '../../components/OfflineDownloadUi';
import { TextField } from '../../components/TextField';
import { deviceExport, deviceImport, deviceWipe } from '../../device/deviceClient';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { downloadText } from './exportCsv';

/**
 * "Where your data lives" (docs/adr/060-storage-modes.md): shows whether the data is on this
 * device or in the PennyPeak cloud, and moves it to the other place. A move copies first and only
 * then switches; the old copy is deleted last, and only if the person asked.
 */
export function StorageSection() {
  const { t } = useT();
  const { state, mode, authedGet, adoptDevice } = useAuth();
  const [open, setOpen] = useState(false);
  const [deleteCloud, setDeleteCloud] = useState(false);
  const [password, setPassword] = useState('');
  // When this device already has data: replace it with the cloud copy, or add the cloud copy to it.
  const [choice, setChoice] = useState<'replace' | 'merge' | null>(null);
  const [needsChoice, setNeedsChoice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  async function downloadBackup() {
    setBusy(true);
    setMessage(null);
    try {
      const backup = await deviceExport();
      downloadText(
        `pennypeak-backup-${backup.exportedAt.slice(0, 10)}.json`,
        JSON.stringify(backup),
        'application/json',
      );
    } catch {
      setMessage({ text: t('data.failed'), ok: false });
    } finally {
      setBusy(false);
    }
  }

  async function moveToDevice() {
    if (busy || state.status !== 'authenticated') return;
    setBusy(true);
    setMessage(null);
    const token = state.accessToken;
    try {
      const backup = await authedGet<BackupFile>('/backup');
      if (choice === 'replace') await deviceWipe();
      await deviceImport(backup, choice === 'merge' ? 'merge' : 'restore');
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setNeedsChoice(true);
        setMessage({ text: t('store.deviceUsed'), ok: false });
      } else {
        setMessage({ text: errorText(error, t, 'store.failed'), ok: false });
      }
      setBusy(false);
      return;
    }
    // The data is on the device. Delete the cloud copy last, while the cloud session still exists.
    let cloudLeft = false;
    if (deleteCloud) {
      cloudLeft = !(await cloudApi('DELETE', '/me', { password }, token).then(
        () => true,
        () => false,
      ));
    }
    await adoptDevice();
    setMessage({ text: cloudLeft ? t('store.movedCloudLeft') : t('store.moved'), ok: !cloudLeft });
    setBusy(false);
    setOpen(false);
  }

  const button =
    'min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-60';

  return (
    <section aria-labelledby="store-title" className="mt-6">
      <h2 id="store-title" className="font-display text-xl font-semibold text-gray-900">
        {t('store.settingsTitle')}
      </h2>
      <p className="mt-1 text-sm text-gray-600">
        {mode === 'device' ? t('store.nowDevice') : t('store.nowCloud')}
      </p>

      {mode === 'device' ? (
        <>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link to="/move-to-cloud" className={`${button} flex items-center`}>
              {t('store.toCloud')}
            </Link>
          </div>
          <p className="mt-1 text-sm text-gray-600">{t('store.toCloudText')}</p>
          <h3 className="mt-4 text-sm font-medium text-gray-800">{t('store.backupTitle')}</h3>
          <p className="mt-1 text-sm text-gray-600">{t('store.backupText')}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void downloadBackup()}
            className={`${button} mt-2`}
          >
            {t('store.backupDownload')}
          </button>
          <OfflineSection />
        </>
      ) : !open ? (
        <>
          <button type="button" onClick={() => setOpen(true)} className={`${button} mt-3`}>
            {t('store.toDevice')}
          </button>
          <p className="mt-1 text-sm text-gray-600">{t('store.toDeviceText')}</p>
        </>
      ) : (
        <form
          className="mt-3 flex max-w-sm flex-col gap-3 rounded-2xl border-2 border-gray-200 bg-white p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void moveToDevice();
          }}
        >
          <p className="text-sm text-gray-800">{t('store.toDeviceText')}</p>
          {needsChoice && (
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">{t('store.deviceUsed')}</legend>
              {(
                [
                  ['merge', 'store.merge'],
                  ['replace', 'store.replace'],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-start gap-3 text-sm text-gray-800">
                  <input
                    type="radio"
                    name="device-conflict"
                    checked={choice === value}
                    onChange={() => setChoice(value)}
                    className="mt-0.5 size-5 shrink-0 accent-emerald-700"
                  />
                  {t(label)}
                </label>
              ))}
            </fieldset>
          )}
          <label className="flex items-start gap-3 text-sm text-gray-800">
            <input
              type="checkbox"
              checked={deleteCloud}
              onChange={(event) => setDeleteCloud(event.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-emerald-700"
            />
            {t('store.deleteCloud')}
          </label>
          {deleteCloud && (
            <TextField
              label={t('store.password')}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy || (deleteCloud && !password) || (needsChoice && !choice)}
              className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {busy ? t('store.moving') : t('store.move')}
            </button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className={button}>
              {t('common.cancel')}
            </button>
          </div>
        </form>
      )}
      <p
        role={message && !message.ok ? 'alert' : 'status'}
        className={`mt-2 min-h-5 text-sm ${message && !message.ok ? 'text-red-700' : 'text-gray-600'}`}
      >
        {message?.text ?? ''}
      </p>
    </section>
  );
}

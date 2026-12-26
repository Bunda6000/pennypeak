import { backupSchema, CURRENCY_CODES, type CurrencyCode } from '@pennypeak/shared';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { CountryField } from '../../components/CountryField';
import { currencyFor, firstGuess } from '../../countryGuess';
import { currencyName } from '../../currencyName';
import { DownloadChoice } from '../../components/OfflineDownloadUi';
import { deviceImport } from '../../device/deviceClient';
import {
  formatMegabytes,
  offlineDownloader,
  useOfflineDownload,
} from '../../device/offlineDownload';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { PublicHeader } from '../auth/PublicHeader';
import { LegalLinks } from '../legal/LegalLinks';

type Choice = 'device' | 'cloud' | null;

/**
 * The first question a new person answers: where should my data live? On this device (private, no
 * account) or in the PennyPeak cloud (an account, every device). Settings can change it later and
 * moves the data across (docs/adr/060-storage-modes.md).
 */
export function StartPage() {
  const { t } = useT();
  const { state, startOnDevice, adoptDevice } = useAuth();
  const [choice, setChoice] = useState<Choice>(null);
  const [guess] = useState(firstGuess);
  const [country, setCountry] = useState(guess.country);
  const [currency, setCurrency] = useState<CurrencyCode>(guess.currency);
  const { supported, size } = useOfflineDownload();
  useEffect(() => {
    if (choice === 'device') void offlineDownloader().ensureSize();
  }, [choice]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  if (state.status === 'authenticated') return <Navigate to="/" replace />;

  async function startHere() {
    setBusy(true);
    setProblem(null);
    try {
      await startOnDevice({ currency, ...(country && { country }) });
    } catch {
      setProblem(t('store.startFailed'));
      setBusy(false);
    }
  }

  async function restore(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setProblem(null);
    try {
      const parsed = backupSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw new Error('not a backup');
      await deviceImport(parsed.data);
      await adoptDevice();
    } catch {
      setProblem(t('store.restoreFailed'));
      setBusy(false);
    }
  }

  const card = (selected: boolean) =>
    `flex w-full flex-col gap-1 rounded-2xl border-2 bg-white p-4 text-left ${
      selected ? 'border-emerald-700' : 'border-gray-200 hover:border-gray-300'
    }`;

  return (
    <>
      <PublicHeader />
      <section className="mx-auto max-w-sm p-4 md:p-6">
        <h1 className="font-display text-xl font-bold sm:text-2xl">{t('store.title')}</h1>
        <p className="mt-2 text-sm text-gray-600">{t('store.intro')}</p>

        <div className="mt-5 flex flex-col gap-3" role="radiogroup" aria-label={t('store.title')}>
          <button
            type="button"
            role="radio"
            aria-checked={choice === 'device'}
            onClick={() => setChoice('device')}
            className={card(choice === 'device')}
          >
            <span className="font-medium text-gray-900">{t('store.device')}</span>
            <span className="text-sm text-gray-700">{t('store.deviceText')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={choice === 'cloud'}
            onClick={() => setChoice('cloud')}
            className={card(choice === 'cloud')}
          >
            <span className="font-medium text-gray-900">{t('store.cloud')}</span>
            <span className="text-sm text-gray-700">{t('store.cloudText')}</span>
          </button>
        </div>

        {choice === 'device' && (
          <div className="mt-5 flex flex-col gap-4">
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              {t('store.deviceNote')}
            </p>
            <CountryField
              value={country}
              onChange={(next) => {
                setCountry(next);
                setCurrency(currencyFor(next) ?? currency);
              }}
            />
            <div className="block text-sm">
              <label htmlFor="start-currency" className="font-medium text-gray-800">
                {t('reg.currency')}
              </label>
              <select
                id="start-currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value as CurrencyCode)}
                className="mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
              >
                {CURRENCY_CODES.map((code) => (
                  <option key={code} value={code}>
                    {currencyName(code)}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-gray-600">{t('reg.currencyHint')}</span>
            </div>
            {supported && (
              <div className="flex flex-col gap-1">
                <p className="text-sm text-gray-700">
                  {t('offline.startText', {
                    size: size === null ? t('offline.sizeUnknown') : formatMegabytes(size),
                  })}
                </p>
                <DownloadChoice />
              </div>
            )}
            {problem && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
                {problem}
              </p>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void startHere()}
              className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60"
            >
              {busy ? t('store.starting') : t('store.start')}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(event) => void restore(event)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
              className="text-sm text-emerald-700 underline disabled:opacity-60"
            >
              {t('store.restore')}
            </button>
          </div>
        )}

        {choice === 'cloud' && (
          <div className="mt-5">
            <Link
              to="/register"
              className="flex min-h-11 items-center justify-center rounded-xl bg-emerald-700 px-4 py-2 font-medium text-white shadow-sm hover:bg-emerald-800"
            >
              {t('store.cloudAction')}
            </Link>
          </div>
        )}

        <p className="mt-6 text-sm text-gray-600">
          <Link to="/login" className="text-emerald-700 underline">
            {t('welcome.haveAccount')}
          </Link>
        </p>
        <LegalLinks deletion={false} />
      </section>
    </>
  );
}

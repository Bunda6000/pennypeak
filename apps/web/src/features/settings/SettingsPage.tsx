import { CURRENCY_CODES, type CurrencyCode } from '@pennypeak/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import type { MessageKey } from '../../i18n/messages';
import { currencyName } from '../../currencyName';
import { PageHeader } from '../../components/PageHeader';
import { useT } from '../../i18n/translate';
import { getCurrency } from '../../money';
import { type ThemePreference, useThemePreference } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { CoachIdeasSettings } from './CoachIdeasSettings';
import { CoachNotifications } from './CoachNotifications';
import { BillAiSetting } from './BillAiSetting';
import { DownloadData } from './DownloadData';
import { DeleteAccount } from './DeleteAccount';
import { StorageSection } from './StorageSection';

interface ThemeOption {
  value: ThemePreference;
  label: MessageKey;
  text: MessageKey;
  /** A small sample of the style: its page colour, its card and its accent. */
  swatch?: [string, string, string];
}

const CLASSIC: ThemeOption[] = [
  { value: 'light', label: 'set.themeLight', text: 'set.themeLightText' },
  { value: 'dark', label: 'set.themeDark', text: 'set.themeDarkText' },
  { value: 'system', label: 'set.themeSystem', text: 'set.themeSystemText' },
];

/** The four styles (ADR-043). */
const STYLE_OPTIONS: ThemeOption[] = [
  {
    value: 'glass',
    label: 'set.themeGlass',
    text: 'set.themeGlassText',
    swatch: ['#1f1c19', '#4a4640', '#f2c14e'],
  },
  {
    value: 'minted',
    label: 'set.themeMinted',
    text: 'set.themeMintedText',
    swatch: ['#24211d', '#e9b947', '#36332e'],
  },
  {
    value: 'ledger',
    label: 'set.themeLedger',
    text: 'set.themeLedgerText',
    swatch: ['#f4efe3', '#fbf8f1', '#2b2824'],
  },
  {
    value: 'blocks',
    label: 'set.themeBlocks',
    text: 'set.themeBlocksText',
    swatch: ['#f3eee4', '#f2c14e', '#4f6d8a'],
  },
];

/** Currency (ADR-038): which currency amounts are shown in. Never converts anything. */
export function SettingsPage() {
  const { changeCurrency, logoutEverywhere, mode } = useAuth();
  const onDevice = mode === 'device';
  const { t } = useT();
  const [loggingOut, setLoggingOut] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const currency = getCurrency();
  const [theme, setTheme] = useThemePreference();

  async function pick(next: CurrencyCode) {
    if (saving || next === currency) return;
    setSaving(true);
    setMessage(null);
    try {
      await changeCurrency(next);
      setMessage({ text: t('set.currencySaved'), ok: true });
    } catch {
      setMessage({ text: t('set.currencyFailed'), ok: false });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mx-auto max-w-md md:max-w-3xl p-4">
      <PageHeader backTo="/" backLabel={t('goals.home')} title={t('set.title')} />
      <p className="mt-1 text-sm text-gray-600">{t('set.intro')}</p>

      <label className="mt-4 block text-sm">
        <span className="text-gray-700">{t('set.currencyLabel')}</span>
        <select
          value={currency}
          disabled={saving}
          onChange={(event) => void pick(event.target.value as CurrencyCode)}
          className="mt-1 block w-full max-w-xs rounded-xl border border-gray-300 bg-white px-3 py-2"
        >
          {CURRENCY_CODES.map((code) => (
            <option key={code} value={code}>
              {currencyName(code)}
            </option>
          ))}
        </select>
      </label>
      <p
        role={message && !message.ok ? 'alert' : 'status'}
        className={`mt-1 min-h-5 text-sm ${message && !message.ok ? 'text-red-700' : 'text-gray-600'}`}
      >
        {message?.text ?? ''}
      </p>

      <fieldset className="mt-6">
        <legend className="font-display text-xl font-semibold text-gray-900">
          {t('set.appearance')}
        </legend>
        {(
          [
            ['set.themeClassic', CLASSIC],
            ['set.themeStyles', STYLE_OPTIONS],
          ] as const
        ).map(([heading, options]) => (
          <div key={heading} className="mt-3">
            <p className="text-sm font-medium text-gray-700">{t(heading)}</p>
            <div className="mt-2 flex flex-col gap-2">
              {options.map((option) => (
                <label
                  key={option.value}
                  className="flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 border-gray-200 bg-white px-4 has-checked:border-emerald-700 has-focus-visible:ring-2 has-focus-visible:ring-emerald-500"
                >
                  <input
                    type="radio"
                    name="theme"
                    value={option.value}
                    checked={theme === option.value}
                    onChange={() => setTheme(option.value)}
                    className="size-5 shrink-0 accent-emerald-700"
                  />
                  <span className="mr-auto">
                    <span className="block font-medium text-gray-900">{t(option.label)}</span>
                    <span className="block text-sm text-gray-600">{t(option.text)}</span>
                  </span>
                  {option.swatch && (
                    <span
                      aria-hidden="true"
                      data-testid={`swatch-${option.value}`}
                      className="relative h-9 w-12 shrink-0 overflow-hidden rounded-lg border border-black/15"
                      style={{ background: option.swatch[0] }}
                    >
                      <span
                        className="absolute inset-x-1.5 top-1.5 h-3.5 rounded"
                        style={{ background: option.swatch[1] }}
                      />
                      <span
                        className="absolute right-1.5 bottom-1.5 size-2.5 rounded-full"
                        style={{ background: option.swatch[2] }}
                      />
                    </span>
                  )}
                </label>
              ))}
            </div>
          </div>
        ))}
        <p className="mt-2 text-sm text-gray-600">{t('set.themeNote')}</p>
      </fieldset>

      <StorageSection />

      <CoachIdeasSettings />

      {/* Notifications, the AI reader and feedback need a server, so a device has none of them. */}
      {!onDevice && <CoachNotifications />}

      {!onDevice && <BillAiSetting />}

      {!onDevice && (
        <Link
          to="/connect"
          className="mt-6 flex min-h-14 items-center gap-3 rounded-2xl border-2 border-gray-200 bg-white px-4 hover:bg-gray-50"
        >
          <span className="mr-auto">
            <span className="block font-medium text-gray-900">{t('conn.link')}</span>
            <span className="block text-sm text-gray-600">{t('conn.linkText')}</span>
          </span>
          <span aria-hidden="true" className="text-gray-500">
            ›
          </span>
        </Link>
      )}

      <DownloadData />

      <h2 className="mt-6 font-display text-xl font-semibold text-gray-900">{t('set.security')}</h2>
      <p className="mt-1 text-sm text-gray-600">
        {onDevice ? t('set.deviceSecurity') : t('set.securityText')}
      </p>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {problem}
        </p>
      )}
      {!onDevice && (
        <button
          type="button"
          disabled={loggingOut}
          onClick={() => {
            setLoggingOut(true);
            logoutEverywhere().catch(() => {
              setLoggingOut(false);
              setProblem(t('set.logoutFailed'));
            });
          }}
          className="mt-3 rounded-xl border border-gray-300 bg-white px-4 py-2 hover:bg-gray-50 disabled:opacity-60"
        >
          {t('set.logoutAll')}
        </button>
      )}

      <DeleteAccount />

      {!onDevice && (
        <p className="mt-8 text-sm">
          <Link to="/feedback" state={{ from: '/settings' }} className="text-emerald-700 underline">
            {t('fb.link')}
          </Link>
        </p>
      )}
      <p className="mt-3 text-sm">
        <Link to="/privacy" className="text-emerald-700 underline">
          {t('legal.privacy')}
        </Link>
      </p>
    </section>
  );
}

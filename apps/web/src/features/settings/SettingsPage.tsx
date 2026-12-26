import { CURRENCY_CODES, type CurrencyCode } from '@pennypeak/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { MessageKey } from '../../i18n/messages';
import { currencyName } from '../../currencyName';
import { currencyFor } from '../../countryGuess';
import { CountryField } from '../../components/CountryField';
import { PageHeader } from '../../components/PageHeader';
import { useT } from '../../i18n/translate';
import { getCurrency } from '../../money';
import { type ThemePreference, useThemePreference } from '../../theme';
import { useAuth } from '../auth/AuthContext';
import { CoachIdeasSettings } from './CoachIdeasSettings';
import { Notifications } from './Notifications';
import { BillAiSetting } from './BillAiSetting';
import { DownloadData } from './DownloadData';
import { DeleteAccount } from './DeleteAccount';
import { SettingsGroup } from './SettingsGroup';
import { StorageSection } from './StorageSection';

const THEMES: { value: ThemePreference; label: MessageKey; text: MessageKey }[] = [
  { value: 'light', label: 'set.themeLight', text: 'set.themeLightText' },
  { value: 'dark', label: 'set.themeDark', text: 'set.themeDarkText' },
  { value: 'system', label: 'set.themeSystem', text: 'set.themeSystemText' },
];

/** Every setting, by subject: each opens in place, so the page is one short list. */
export function SettingsPage() {
  const { state, changeCurrency, changeCountry, logoutEverywhere, mode } = useAuth();
  const country = state.status === 'authenticated' ? state.user.country : null;
  const onDevice = mode === 'device';
  const { t } = useT();
  const [loggingOut, setLoggingOut] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const currency = getCurrency();
  const [theme, setTheme] = useThemePreference();

  const navigate = useNavigate();
  /** The money of the country just chosen, when it is not the one in use. */
  const [offer, setOffer] = useState<CurrencyCode | null>(null);

  const pick = (next: CurrencyCode) => {
    if (next === currency) return;
    setOffer(null);
    // A new currency draws every screen again; the address keeps this section open through it.
    void navigate('#currency', { replace: true });
    void save(() => changeCurrency(next));
  };
  const move = (next: string) => {
    if (next === country) return;
    void save(async () => {
      await changeCountry(next);
      const local = currencyFor(next);
      setOffer(local && local !== currency ? local : null);
    });
  };

  async function save(change: () => Promise<void>) {
    if (saving) return;
    setSaving(true);
    setMessage(null);
    try {
      await change();
      setMessage({ text: t('set.currencySaved'), ok: true });
    } catch {
      setMessage({ text: t('set.currencyFailed'), ok: false });
    } finally {
      setSaving(false);
    }
  }

  const themeLabel = THEMES.find((option) => option.value === theme)!.label;

  return (
    <section className="mx-auto max-w-md p-4 md:max-w-3xl">
      <PageHeader backTo="/" backLabel={t('goals.home')} title={t('nav.settings')} />

      <SettingsGroup id="currency" title={t('set.title')} hint={currencyName(currency)}>
        <CountryField value={country} disabled={saving} onChange={move} />
        {offer && (
          <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm">
            <p className="text-emerald-900">
              {t('set.offerCurrency', { currency: currencyName(offer) })}
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => pick(offer)}
                className="min-h-11 rounded-xl bg-emerald-700 px-4 font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
              >
                {t('set.offerYes', { code: offer })}
              </button>
              <button
                type="button"
                onClick={() => setOffer(null)}
                className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 font-medium text-gray-800"
              >
                {t('set.offerNo', { code: currency })}
              </button>
            </div>
          </div>
        )}
        <p className="mt-6 text-sm text-gray-600">{t('set.intro')}</p>
        <label className="mt-4 block text-sm">
          <span className="text-gray-700">{t('set.currencyLabel')}</span>
          <select
            value={currency}
            disabled={saving}
            onChange={(event) => pick(event.target.value as CurrencyCode)}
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
      </SettingsGroup>

      <SettingsGroup id="look" title={t('set.appearance')} hint={t(themeLabel)}>
        <fieldset>
          <legend className="sr-only">{t('set.appearance')}</legend>
          <div className="mt-2 flex flex-col gap-2">
            {THEMES.map((option) => (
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
                <span>
                  <span className="block font-medium text-gray-900">{t(option.label)}</span>
                  <span className="block text-sm text-gray-600">{t(option.text)}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm text-gray-600">{t('set.themeNote')}</p>
        </fieldset>
      </SettingsGroup>

      <SettingsGroup id="coach-ideas" title={t('nav.coach')} hint={t('set.coachHint')}>
        <CoachIdeasSettings />
        {/* Notifications and the AI reader need a server, so a device has none of them. */}
        {!onDevice && <Notifications />}
        {!onDevice && <BillAiSetting />}
      </SettingsGroup>

      <SettingsGroup id="data" title={t('set.data')} hint={t('set.dataHint')}>
        <StorageSection />
        <DownloadData />
      </SettingsGroup>

      {!onDevice && (
        <Link
          to="/connect"
          className="mt-3 flex min-h-16 items-center gap-3 rounded-2xl border border-gray-200 bg-white px-4 shadow-sm hover:bg-gray-50"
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

      <SettingsGroup
        id="security"
        title={t('set.security')}
        hint={t(onDevice ? 'set.securityHintDevice' : 'set.securityHint')}
      >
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
      </SettingsGroup>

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

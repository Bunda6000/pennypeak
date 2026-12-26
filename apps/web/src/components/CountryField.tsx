import { COUNTRY_CODES } from '@pennypeak/shared';
import { useId, useMemo } from 'react';
import { currentLocale } from '../i18n/language';
import { MK_COUNTRIES } from '../i18n/names.mk';
import { useT } from '../i18n/translate';
import { SearchSelect } from './SearchSelect';

/** Every country in the app's language, in its alphabetical order. */
function countryOptions(locale: string) {
  const named = (language: string) => {
    try {
      return new Intl.DisplayNames(language, { type: 'region' });
    } catch {
      return null;
    }
  };
  const macedonian = locale.startsWith('mk');
  const own = macedonian ? null : named(locale);
  const english = named('en');
  return COUNTRY_CODES.map((code) => ({
    value: code,
    label: (macedonian ? MK_COUNTRIES[code] : own?.of(code)) ?? code,
    // Found by its code and its English name too, whatever the app's language is.
    words: `${code} ${english?.of(code) ?? ''}`,
  })).sort((a, b) => a.label.localeCompare(b.label, locale));
}

/** "Country you live in", with why PennyPeak asks. */
export function CountryField({
  value,
  onChange,
  disabled,
}: {
  value: string | null;
  onChange: (country: string) => void;
  disabled?: boolean;
}) {
  const { t } = useT();
  const id = useId();
  const locale = currentLocale();
  const options = useMemo(() => countryOptions(locale), [locale]);
  return (
    <div className="block text-sm">
      <label htmlFor={id} className="font-medium text-gray-800">
        {t('country.label')}
      </label>
      <SearchSelect
        id={id}
        options={options}
        value={value ?? ''}
        onChange={onChange}
        placeholder={t('country.choose')}
        search={t('country.search')}
        disabled={disabled}
        describedBy={`${id}-hint`}
      />
      <span id={`${id}-hint`} className="mt-1 block text-xs text-gray-600">
        {t('country.hint')}
      </span>
    </div>
  );
}

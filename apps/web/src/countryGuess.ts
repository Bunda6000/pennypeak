import {
  COUNTRY_CODES,
  countryCurrency,
  type CurrencyCode,
  isCountryCode,
  isCurrencyCode,
} from '@pennypeak/shared';
import { guessCurrency } from './currencyGuess';
import { deviceLanguages, getLanguage } from './i18n/language';

/**
 * The country whose clock the phone runs on ("Europe/Skopje" → MK). Most people keep their phone in
 * English, so "en-GB" says nothing about where they live, while the clock does. Null when the
 * browser cannot tell.
 */
export function countryOfTimeZone(
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string | null {
  try {
    return (
      COUNTRY_CODES.find((code) => {
        const locale = new Intl.Locale(`und-${code}`) as Intl.Locale & {
          getTimeZones?: () => string[];
          timeZones?: string[];
        };
        return (locale.getTimeZones?.() ?? locale.timeZones ?? []).includes(timeZone);
      }) ?? null
    );
  } catch {
    return null;
  }
}

/** Where the person most likely lives: by the phone's clock, else by its language ("mk-MK" → MK). */
export function guessCountry(
  wanted: readonly string[] = deviceLanguages(),
  timeZone?: string,
): string | null {
  const byClock = countryOfTimeZone(timeZone);
  if (byClock) return byClock;
  for (const tag of wanted) {
    const region = tag
      .split(/[-_]/)
      .slice(1)
      .map((part) => part.toUpperCase())
      .find(isCountryCode);
    if (region) return region;
  }
  return null;
}

/** The app's currency for a country; null when the app does not offer that country's money. */
export function currencyFor(country: string): CurrencyCode | null {
  const currency = countryCurrency(country);
  return currency && isCurrencyCode(currency) ? currency : null;
}

/** What the sign-up form starts with. */
export function firstGuess(): { country: string | null; currency: CurrencyCode } {
  const country = guessCountry();
  return {
    country,
    currency: (country && currencyFor(country)) || guessCurrency(undefined, getLanguage()),
  };
}

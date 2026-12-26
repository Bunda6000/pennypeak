import {
  countryCurrency,
  type CurrencyCode,
  isCountryCode,
  isCurrencyCode,
} from '@pennypeak/shared';
import { guessCurrency } from './currencyGuess';
import { deviceLanguages, getLanguage } from './i18n/language';

/** The country in the phone's settings ("mk-MK" → MK); null when they name none. */
export function guessCountry(wanted: readonly string[] = deviceLanguages()): string | null {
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

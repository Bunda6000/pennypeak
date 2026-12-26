import { DEFAULT_CURRENCY, type CurrencyCode, isCurrencyCode } from '@pennypeak/shared';
import { currentLocale } from './i18n/language';

let current: CurrencyCode = DEFAULT_CURRENCY;

/** The user's currency, set once after login and again when they change it in Settings (ADR-038). */
export function setCurrency(currency: CurrencyCode): void {
  // An unknown code (an older server answer, say) keeps the default rather than breaking every amount.
  current = isCurrencyCode(currency) ? currency : DEFAULT_CURRENCY;
}

/** An amount in another currency, with its code: 2000 USD → "USD 20.00". */
export function formatForeign(minor: number, currency: string, locale = currentLocale()): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

export const getCurrency = (): CurrencyCode => current;

/**
 * An amount in the user's currency. `minor` is in hundredths, as the API sends it: 127088 → "$1,270.88".
 * Whole amounts drop the cents ("$1,250"). The number is never converted: only the label differs.
 */
export function formatMoney(minor: number, locale = currentLocale()): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: current,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    trailingZeroDisplay: 'stripIfInteger',
  }).format(minor / 100);
}

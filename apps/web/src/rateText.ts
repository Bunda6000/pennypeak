import { currentLocale } from './i18n/language';

/** "57.4946": enough digits to check the sum, whatever the two currencies are. */
export const rateText = (rate: number): string =>
  new Intl.NumberFormat(currentLocale(), { maximumSignificantDigits: 6 }).format(rate);

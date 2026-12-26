import { currentLocale } from './i18n/language';
import { MK_CURRENCIES } from './i18n/names.mk';

/** "USD – US Dollar", named in the app's language. */
export function currencyName(code: string): string {
  try {
    const locale = currentLocale();
    const name = new Intl.DisplayNames(locale, { type: 'currency' }).of(code);
    const known = name && name !== code ? name : locale.startsWith('mk') && MK_CURRENCIES[code];
    return known ? `${code} – ${known}` : code;
  } catch {
    return code;
  }
}

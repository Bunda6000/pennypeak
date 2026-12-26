import { emailCurrency, type ReaderPlace } from '@pennypeak/shared';
import { taxNumbers } from './scanMemory';

/** Who the receipt is scanned for, and what the last receipts of a trip were in. */
export interface ScanPlace extends ReaderPlace {
  trip: string | null;
  /** The person said what this receipt is in, whatever was read. */
  chosen?: string;
}

/** `before` and `after` an amount; `alone` also counts by itself (a column headed "EUR"). */
const SIGNS: { code: string; near: string; alone?: string }[] = [
  { code: 'MKD', near: 'ден(?:ари|\\.)?|den', alone: 'MKD|МКД|денари' },
  { code: 'EUR', near: '€', alone: '€|EUR|EURO|eur' },
  { code: 'TRY', near: 'TL|TRY|₺' },
  { code: 'GBP', near: '£', alone: 'GBP' },
  { code: 'CHF', near: 'Fr\\.?|SFr\\.?', alone: 'CHF' },
  { code: 'RSD', near: 'din|дин|РСД', alone: 'RSD' },
  { code: 'PLN', near: 'z[łl]', alone: 'PLN' },
  { code: 'CZK', near: 'K[čc]', alone: 'CZK' },
  { code: 'HUF', near: 'Ft', alone: 'HUF' },
  { code: 'RON', near: 'lei', alone: 'RON' },
  { code: 'BRL', near: 'R\\$', alone: 'BRL' },
  { code: 'USD', near: 'US\\$', alone: 'USD' },
  { code: 'CAD', near: 'C\\$|CA\\$', alone: 'CAD' },
  { code: 'AUD', near: 'A\\$|AU\\$', alone: 'AUD' },
  { code: 'NZD', near: 'NZ\\$', alone: 'NZD' },
  { code: 'HKD', near: 'HK\\$', alone: 'HKD' },
  { code: 'SGD', near: 'S\\$', alone: 'SGD' },
  { code: 'MXN', near: 'MX\\$', alone: 'MXN' },
  { code: 'JPY', near: '円', alone: 'JPY' },
  { code: 'CNY', near: '元|RMB', alone: 'CNY' },
  { code: 'INR', near: '₹|Rs\\.?', alone: 'INR' },
  { code: 'ILS', near: '₪', alone: 'ILS' },
  { code: 'KRW', near: '₩', alone: 'KRW' },
  { code: 'THB', near: '฿', alone: 'THB' },
  { code: 'PHP', near: '₱' },
  { code: 'RUB', near: '₽|руб', alone: 'RUB' },
  { code: 'MYR', near: 'RM', alone: 'MYR' },
  { code: 'IDR', near: 'Rp\\.?', alone: 'IDR' },
  { code: 'ZAR', near: 'ZAR' },
  { code: 'SEK', near: 'SEK', alone: 'SEK' },
  { code: 'NOK', near: 'NOK', alone: 'NOK' },
  { code: 'DKK', near: 'DKK', alone: 'DKK' },
  // Signs several countries use; whose it is depends on the person.
  { code: '$', near: '\\$' },
  { code: '¥', near: '¥' },
  { code: 'kr', near: 'kr\\.?' },
];
const MONEY = '\\d[.,]\\d{2}';
const PATTERNS = SIGNS.map(({ code, near, alone }) => ({
  code,
  pattern: new RegExp(
    [
      `(?<![\\p{L}$])(?:${near})\\s?(?=\\d)`,
      `(?<=${MONEY}\\s?)(?:${near})(?![\\p{L}\\d])`,
      ...(alone ? [`(?<!\\p{L})(?:${alone})(?!\\p{L})`] : []),
    ].join('|'),
    'gu',
  ),
}));

/** The currency printed on a receipt (the one it names most), or null when it names none. */
export function printedCurrency(text: string): string | null {
  let best: string | null = null;
  let most = 0;
  for (const { code, pattern } of PATTERNS) {
    const count = text.match(pattern)?.length ?? 0;
    if (count > most) [best, most] = [code, count];
  }
  return best;
}

/** What a receipt is in, and whether anything said so (`known`) or it is only the usual one. */
export function currencyOf(
  text: string,
  { currency: own, country, trip, chosen }: ScanPlace,
): { currency: string | null; known: boolean } {
  if (chosen) return { currency: chosen, known: true };
  const printed = printedCurrency(text);
  if (printed) return { currency: emailCurrency(printed, own ?? '', country, trip), known: true };
  // North Macedonian receipts often name no currency, but always the shop's tax number.
  if (taxNumbers(text).length > 0) return { currency: 'MKD', known: true };
  return { currency: trip ?? own, known: trip !== null };
}

const TRIP_KEY = 'pp.tripCurrency';
/** A trip whose last receipt is this long ago is over. */
const TRIP_DAYS = 14;

/** The currency the person last chose for a receipt; kept on this phone only. */
export function readTrip(today: string): string | null {
  try {
    const { currency, day } = JSON.parse(localStorage.getItem(TRIP_KEY) ?? '{}') as {
      currency?: unknown;
      day?: unknown;
    };
    if (typeof currency !== 'string' || typeof day !== 'string') return null;
    return Date.parse(today) - Date.parse(day) <= TRIP_DAYS * 86_400_000 ? currency : null;
  } catch {
    return null;
  }
}

/** Null ends the trip. */
export function rememberTrip(currency: string | null, today: string): void {
  try {
    if (currency) localStorage.setItem(TRIP_KEY, JSON.stringify({ currency, day: today }));
    else localStorage.removeItem(TRIP_KEY);
  } catch {
    // Without storage nothing is suggested, and nothing breaks.
  }
}

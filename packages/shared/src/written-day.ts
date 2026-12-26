import { countryCurrency, type ReaderPlace } from './country.js';

/**
 * Days written in numbers: "01/08/2027" is 8 January in the United States and 1 August nearly
 * everywhere else. The document decides when it can; otherwise the person's country does, and only
 * for documents from home. When neither says, both days are given and the person is asked.
 */
export type DayOrder = 'day-first' | 'month-first' | null;

const MONTH_FIRST = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'FM', 'MH', 'PW', 'PH']);
/** Both ways are in daily use. */
const BOTH_WAYS = new Set(['CA']);
/** Money of countries that write the month first, or both ways. */
const UNCLEAR_MONEY = new Set(['USD', 'CAD', 'PHP']);

function orderAtHome({ country, currency }: ReaderPlace): DayOrder {
  if (country) {
    if (BOTH_WAYS.has(country)) return null;
    return MONTH_FIRST.has(country) ? 'month-first' : 'day-first';
  }
  return currency && UNCLEAR_MONEY.has(currency) ? null : 'day-first';
}

/** `money` is the currency the document is in, or null when it does not say. */
export function dayOrder(text: string, money: string | null, place: ReaderPlace): DayOrder {
  let dayFirst = false;
  let monthFirst = false;
  // "12/20/2026" anywhere on it shows how the others are written.
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})[/-](\d{1,2})[/-](?:\d{4}|\d{2})(?!\d)/g)) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a > 12 && a <= 31 && b <= 12) dayFirst = true;
    if (b > 12 && b <= 31 && a <= 12) monthFirst = true;
  }
  if (dayFirst !== monthFirst) return dayFirst ? 'day-first' : 'month-first';

  const home = countryCurrency(place.country) ?? place.currency;
  if (money === null || money === home) return orderAtHome(place);
  return UNCLEAR_MONEY.has(money) ? null : 'day-first';
}

export interface WrittenDay {
  /** "YYYY-MM-DD"; null when it is not a day, or could be two. */
  day: string | null;
  /** The two days it could be, the month-first one first; empty when it is clear. */
  options: string[];
}

export const realDay = (y: number, month: number, d: number): string | null => {
  const date = new Date(Date.UTC(y, month - 1, d));
  if (
    month < 1 ||
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** "08.01.2027" (always day first), "01/08/2027" or "1-8-27"; null when it is not written like that. */
export function numericDay(raw: string, order: DayOrder): WrittenDay | null {
  const m = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[3])];
  const year = m[4]!.length === 2 ? 2000 + Number(m[4]) : Number(m[4]);
  const dayFirst = realDay(year, b, a);
  const monthFirst = realDay(year, a, b);
  const one = (day: string | null): WrittenDay => ({ day, options: [] });
  if (m[2] === '.' || order === 'day-first')
    return one(dayFirst ?? (m[2] === '.' ? null : monthFirst));
  if (order === 'month-first') return one(monthFirst ?? dayFirst);
  if (!dayFirst || !monthFirst || dayFirst === monthFirst) return one(dayFirst ?? monthFirst);
  return { day: null, options: [monthFirst, dayFirst] };
}

/** How the two days were written: ["2027-01-08", "2027-08-01"] to "01/08/2027". */
export function asWritten(options: string[]): string {
  const [year, month, day] = (options[0] ?? '').split('-');
  return `${month}/${day}/${year}`;
}

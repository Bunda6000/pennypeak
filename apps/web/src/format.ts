import { dateFormat } from './i18n/dates';
import { currentLocale } from './i18n/language';

/** Formats a savings rate fraction, e.g. 0.4377 → "43.8%"; null → "—". */
export function formatRate(rate: number | null, locale = currentLocale()): string {
  if (rate === null) return '—';
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(rate);
}

/** Formats a calendar day, e.g. "2026-11-08" → "Nov 8, 2026". The day never shifts with the time zone. */
export function formatDay(day: string, locale = currentLocale()): string {
  return dateFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}

/** Formats a calendar day without its year, e.g. "2026-12-01" → "1 December". */
export function formatDayMonth(day: string, locale = currentLocale()): string {
  return dateFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

/** The phone's own calendar day as "YYYY-MM-DD" (not UTC, which can still be yesterday). */
export function localDay(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

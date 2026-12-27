import { shiftMonth } from './insights.js';

/** Everyday spending on fewer different days than this says nothing about a whole month. */
export const MIN_SPENDING_DAYS = 5;
/** A gap longer than this at the start or the end of a month means that part is not known. */
export const KNOWN_GAP_DAYS = 7;

/** One day with everyday spending (bill payments left out). */
export interface SpendingDay {
  /** "YYYY-MM-DD". */
  day: string;
  /**
   * `entry`: something the person added. `estimate`: their one rough number for the month so far.
   * `sheet`: a month's total from the spreadsheet import, all of it on the first day.
   * `week`: worked out from two balance checks (ADR-074); it covers every day after `from`.
   */
  source: 'entry' | 'estimate' | 'sheet' | 'week';
  /** `week` only: the day of the check before. */
  from?: string;
}

/** How well this month's everyday spending is known. */
export type SpendingKnown = 'exact' | 'about' | 'unknown';

export interface MonthSpendingKnown {
  known: SpendingKnown;
  /** Different days this month with something added. */
  entryDays: number;
  /** Days since the last thing added, in this month or the one before; null when there is none. */
  quietDays: number | null;
  /** Enough to say whether the person spends too fast. */
  paceKnown: boolean;
}

const DAY_MS = 86_400_000;
const at = (day: string) => new Date(`${day}T00:00:00Z`).getTime();
const dayOfMonth = (day: string) => Number(day.slice(8));
const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

const isKnownDay = (d: SpendingDay) => d.source === 'entry' || d.source === 'week';

/** A checked week stands for each of its days. */
function eachDay(days: readonly SpendingDay[]): SpendingDay[] {
  return days.flatMap((d) => {
    if (d.source !== 'week' || !d.from) return [d];
    const count = Math.round((at(d.day) - at(d.from)) / DAY_MS);
    return Array.from({ length: Math.max(1, count) }, (_, i) => ({
      day: new Date(at(d.day) - i * DAY_MS).toISOString().slice(0, 10),
      source: 'week' as const,
    }));
  });
}

function monthFacts(month: string, days: readonly SpendingDay[]) {
  const inMonth = days.filter((d) => d.day.startsWith(`${month}-`));
  const entries = [...new Set(inMonth.filter(isKnownDay).map((d) => d.day))];
  const estimated = inMonth.some((d) => d.source === 'estimate');
  const sheet = inMonth.some((d) => d.source === 'sheet');
  const first = Math.min(...entries.map(dayOfMonth));
  const last = Math.max(0, ...inMonth.map((d) => dayOfMonth(d.day)));
  return {
    entryDays: entries.length,
    estimated,
    weekly: inMonth.some((d) => d.source === 'week'),
    sheet,
    last,
    startKnown: estimated || sheet || first <= KNOWN_GAP_DAYS,
  };
}

/** Is a finished month's spending known well enough to forecast from it and to score it? */
export function isFullMonth(month: string, days: readonly SpendingDay[]): boolean {
  const { sheet, entryDays, startKnown, last } = monthFacts(month, eachDay(days));
  if (sheet) return true;
  return entryDays >= MIN_SPENDING_DAYS && startKnown && daysIn(month) - last <= KNOWN_GAP_DAYS;
}

/** What is known of the running month on `today` ("YYYY-MM-DD"). `days` also holds last month's. */
export function monthSpendingKnown(
  today: string,
  entries: readonly SpendingDay[],
): MonthSpendingKnown {
  const days = eachDay(entries);
  const month = today.slice(0, 7);
  const facts = monthFacts(month, days);
  const recent = days.filter((d) => d.day >= `${shiftMonth(month, -1)}-01`).map((d) => d.day);
  const latest = recent.sort()[recent.length - 1];
  const quietDays =
    latest === undefined ? null : Math.max(0, Math.round((at(today) - at(latest)) / DAY_MS));
  // On the first day there is nothing to have missed, and in the first week somebody who also
  // added spending last month has most likely just not spent anything yet.
  const early =
    dayOfMonth(today) === 1 ||
    (dayOfMonth(today) <= KNOWN_GAP_DAYS &&
      days.some((d) => d.day.startsWith(shiftMonth(month, -1))));
  const known =
    !facts.startKnown && !early ? 'unknown' : facts.estimated || facts.weekly ? 'about' : 'exact';
  return {
    known,
    entryDays: facts.entryDays,
    quietDays,
    paceKnown:
      known !== 'unknown' &&
      facts.entryDays >= MIN_SPENDING_DAYS &&
      quietDays !== null &&
      quietDays < KNOWN_GAP_DAYS,
  };
}

/**
 * The first day a forecast and a score can be made if the person adds their spending from now on:
 * the first of next month when this month can still become a full one, else a month later.
 */
export function readyOn(today: string, days: readonly SpendingDay[]): string {
  const month = today.slice(0, 7);
  const { known, entryDays } = monthSpendingKnown(today, days);
  const daysLeft = daysIn(month) - dayOfMonth(today) + 1;
  const possible = known !== 'unknown' && entryDays + daysLeft >= MIN_SPENDING_DAYS;
  return `${shiftMonth(month, possible ? 1 : 2)}-01`;
}

import { shiftMonth } from './insights.js';

/** "Usual" is the average of this many whole months. */
export const USUAL_MONTHS = 3;
/** How far back whole months are looked for. */
export const USUAL_WINDOW = 6;
/** A difference is worth a word from this share of the usual, and this share of a month's income. */
export const NOTABLE_SHARE = 0.15;
export const NOTABLE_INCOME_SHARE = 0.01;
/** Before this day of the month one shopping trip would look like a habit. */
export const MIN_COMPARE_DAY = 5;
/** A month with more than this share not sorted into categories cannot be compared by category. */
export const MAX_UNSORTED_SHARE = 0.5;

export interface CategoryRow {
  categoryId: string;
  /** "YYYY-MM-DD". */
  day: string;
  amountMinor: number;
  /** From the spreadsheet: a whole month's total, all of it on the first day. */
  sheet: boolean;
}

export type UsualState = 'above' | 'below' | 'usual' | null;
export type LimitState = 'over' | 'heading' | 'within' | null;

export interface CategoryView {
  categoryId: string;
  spentMinor: number;
  /** What it usually is by this day; null when there is nothing to compare with. */
  usualByNowMinor: number | null;
  /** What a whole month usually is. */
  usualMonthMinor: number | null;
  state: UsualState;
  limitMinor: number | null;
  limitState: LimitState;
}

export interface CategoryViewInput {
  rows: readonly CategoryRow[];
  /** "YYYY-MM": the month shown. */
  month: string;
  /** Its last day to count: today in the running month, else the month's last day. */
  day: number;
  /** The whole months to compare with; see `usualMonths`. */
  baseMonths: readonly string[];
  /** A month's income; 0 when there is none. */
  incomeMinor: number;
  limits: Readonly<Record<string, number>>;
}

const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** The whole months before `month` to compare with, latest first. `isUsable` knows the month's data. */
export function usualMonths(month: string, isUsable: (month: string) => boolean): string[] {
  const months: string[] = [];
  for (let back = 1; back <= USUAL_WINDOW && months.length < USUAL_MONTHS; back += 1) {
    const candidate = shiftMonth(month, -back);
    if (isUsable(candidate)) months.push(candidate);
  }
  return months;
}

/** What was spent up to a day of the month. A spreadsheet total is spread evenly over its month. */
function upTo(rows: readonly CategoryRow[], month: string, share: number, day: number): number {
  return rows
    .filter((r) => r.day.startsWith(`${month}-`))
    .reduce((sum, r) => {
      if (share >= 1) return sum + r.amountMinor;
      if (r.sheet) return sum + r.amountMinor * share;
      return Number(r.day.slice(8)) <= day ? sum + r.amountMinor : sum;
    }, 0);
}

/** Each category of the month against its usual and its limit, the biggest first. */
export function categoryViews(input: CategoryViewInput): CategoryView[] {
  const { rows, month, day, baseMonths, incomeMinor, limits } = input;
  const byCategory = new Map<string, CategoryRow[]>();
  for (const row of rows) {
    byCategory.set(row.categoryId, [...(byCategory.get(row.categoryId) ?? []), row]);
  }
  for (const id of Object.keys(limits)) if (!byCategory.has(id)) byCategory.set(id, []);

  const share = day / daysIn(month);
  const notable =
    (incomeMinor > 0
      ? incomeMinor
      : rows
          .filter((r) => baseMonths.includes(r.day.slice(0, 7)))
          .reduce((sum, r) => sum + r.amountMinor, 0) / Math.max(1, baseMonths.length)) *
    NOTABLE_INCOME_SHARE;

  const views = [...byCategory].map(([categoryId, own]): CategoryView => {
    const spentMinor = Math.round(upTo(own, month, 1, day));
    const totals = baseMonths.map((m) => upTo(own, m, 1, 0));
    // Something bought once in a while (tyres, a registration) has no usual.
    const used = totals.filter((t) => t > 0).length;
    const regular = baseMonths.length > 0 && used >= Math.min(2, baseMonths.length);
    // Whole units: cents in an average only look exact.
    const average = (values: number[]) =>
      Math.round(values.reduce((sum, v) => sum + v, 0) / values.length / 100) * 100;
    const usualMonthMinor = regular ? average(totals) : null;
    const usualByNowMinor = regular
      ? average(baseMonths.map((m) => upTo(own, m, share, day)))
      : null;

    let state: UsualState = null;
    if (usualByNowMinor !== null && day >= MIN_COMPARE_DAY) {
      const difference = spentMinor - usualByNowMinor;
      const worth =
        Math.abs(difference) >= notable && Math.abs(difference) >= usualByNowMinor * NOTABLE_SHARE;
      state = !worth ? 'usual' : difference > 0 ? 'above' : 'below';
    }

    const limitMinor = limits[categoryId] ?? null;
    let limitState: LimitState = null;
    if (limitMinor !== null) {
      const expectedShare =
        usualMonthMinor !== null && usualMonthMinor > 0 && usualByNowMinor !== null
          ? usualByNowMinor / usualMonthMinor
          : share;
      const usedShare = spentMinor / limitMinor;
      limitState =
        spentMinor > limitMinor
          ? 'over'
          : share < 1 && usedShare >= 0.5 && usedShare > expectedShare + 0.1
            ? 'heading'
            : 'within';
    }
    return {
      categoryId,
      spentMinor,
      usualByNowMinor,
      usualMonthMinor,
      state,
      limitMinor,
      limitState,
    };
  });
  return views
    .filter((v) => v.spentMinor > 0 || v.limitMinor !== null || (v.usualMonthMinor ?? 0) > 0)
    .sort(
      (a, b) => b.spentMinor - a.spentMinor || (b.usualMonthMinor ?? 0) - (a.usualMonthMinor ?? 0),
    );
}

/** Two figures are enough for a limit somebody has to remember. */
export function roundLimit(minor: number): number {
  const units = Math.round(minor / 100);
  if (units < 10) return units * 100;
  const step = 10 ** (String(units).length - 2);
  return Math.round(units / step) * step * 100;
}

/**
 * A limit that is known to be possible: halfway from the usual back to the lowest of the recent
 * months. Null when it would not free an amount worth it.
 */
export function suggestLimit(
  usualMonthMinor: number | null,
  recentMonthsMinor: readonly number[],
  incomeMinor: number,
): number | null {
  const lived = recentMonthsMinor.filter((m) => m > 0);
  if (usualMonthMinor === null || lived.length < 2) return null;
  const limit = roundLimit((usualMonthMinor + Math.min(...lived)) / 2);
  const kept = usualMonthMinor - limit;
  return limit > 0 && kept > 0 && kept >= incomeMinor * NOTABLE_INCOME_SHARE ? limit : null;
}

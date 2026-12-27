import { incomeInMonth, type IncomeSource } from './monthly-totals.js';
import { shiftMonth } from './insights.js';

/** After this many days without a check the weekly habit is over, and the next one starts afresh. */
export const WEEKLY_LAPSE_DAYS = 28;
const DAY_MS = 86_400_000;
const at = (day: string) => new Date(`${day}T00:00:00Z`).getTime();

export const addDaysTo = (day: string, days: number) =>
  new Date(at(day) + days * DAY_MS).toISOString().slice(0, 10);
export const daysFromTo = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY_MS);

const isSunday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0;

/** The first Sunday after `day`. */
export const nextSunday = (day: string) =>
  addDaysTo(day, 7 - new Date(`${day}T00:00:00Z`).getUTCDay());

/**
 * Is it time for the next check? On Sundays (unless the last one was only a day or two ago), or
 * a week after the last one when the Sunday was missed.
 */
export function weeklyCheckDue(today: string, last: string | null) {
  const days = last === null ? null : daysFromTo(last, today);
  const active = days !== null && days <= WEEKLY_LAPSE_DAYS;
  return { active, due: active && (days >= 7 || (days >= 3 && isSunday(today))) };
}

export interface PaidIncome extends IncomeSource {
  name: string;
  /** Monthly only: 1 to 31; a shorter month pays on its last day. */
  payDay: number | null;
}

export interface IncomeArrival {
  name: string;
  amountMinor: number;
  day: string;
}

/** The income whose pay day is after `from` and up to `to` (both "YYYY-MM-DD"). */
export function incomeArrivals(
  sources: readonly PaidIncome[],
  from: string,
  to: string,
): IncomeArrival[] {
  const arrivals: IncomeArrival[] = [];
  for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = shiftMonth(month, 1)) {
    const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0));
    for (const source of sources) {
      const amountMinor = incomeInMonth([source], month);
      if (amountMinor === 0) continue;
      const day =
        source.recurrence === 'one_off'
          ? source.receivedOn!
          : `${month}-${String(Math.min(source.payDay ?? 1, last.getUTCDate())).padStart(2, '0')}`;
      if (day > from && day <= to) arrivals.push({ name: source.name, amountMinor, day });
    }
  }
  return arrivals.sort((a, b) => a.day.localeCompare(b.day));
}

export interface MoneyOutInput {
  openingMinor: number;
  incomeMinor: number;
  /** Other money that came in. */
  otherMinor: number;
  /** Put into goals, when that money left this account. */
  goalsMinor: number;
  closingMinor: number;
  /** What the balance will still change by for things that already count: a late salary is above
   * 0, a bill that has not left yet below 0. The next check starts from closing + carry. */
  carryMinor: number;
}

/** Everything that left the account for spending and bills since the last check. */
export const moneyOut = (i: MoneyOutInput) =>
  i.openingMinor + i.incomeMinor + i.otherMinor - i.goalsMinor - (i.closingMinor + i.carryMinor);

/** Shares an amount over the months of a period (after `from`, up to `to`) by their days. */
export function splitByMonth(
  amountMinor: number,
  from: string,
  to: string,
): { day: string; amountMinor: number }[] {
  const total = daysFromTo(from, to);
  if (total <= 0) return [];
  const parts: { day: string; amountMinor: number }[] = [];
  let start = from;
  let left = amountMinor;
  while (start < to) {
    const month = addDaysTo(start, 1).slice(0, 7);
    const lastOfMonth = addDaysTo(`${shiftMonth(month, 1)}-01`, -1);
    const end = lastOfMonth < to ? lastOfMonth : to;
    const share = end === to ? left : Math.round((amountMinor * daysFromTo(start, end)) / total);
    parts.push({ day: end, amountMinor: share });
    left -= share;
    start = end;
  }
  return parts;
}

import { describe, expect, it } from 'vitest';
import {
  incomeArrivals,
  moneyOut,
  nextSunday,
  type PaidIncome,
  splitByMonth,
  weeklyCheckDue,
} from './weekly-check.js';

const salary = (payDay: number): PaidIncome => ({
  name: 'Salary',
  recurrence: 'monthly',
  amountMinor: 180_000,
  receivedOn: null,
  startMonth: '2026-12',
  endMonth: null,
  payDay,
});

describe('weekly check', () => {
  it('is due on Sundays, or a week later when the Sunday was missed', () => {
    expect(weeklyCheckDue('2027-01-10', '2027-01-03')).toEqual({ active: true, due: true });
    expect(weeklyCheckDue('2027-01-10', '2027-01-06').due).toBe(true);
    expect(weeklyCheckDue('2027-01-10', '2027-01-08').due).toBe(false);
    expect(weeklyCheckDue('2027-01-08', '2027-01-03').due).toBe(false);
    expect(weeklyCheckDue('2027-01-13', '2027-01-06').due).toBe(true);
  });

  it('is off before the first check and four weeks after the last', () => {
    expect(weeklyCheckDue('2027-01-10', null)).toEqual({ active: false, due: false });
    expect(weeklyCheckDue('2027-02-08', '2027-01-10')).toEqual({ active: false, due: false });
  });

  it('knows the next Sunday', () => {
    expect(nextSunday('2027-01-03')).toBe('2027-01-10');
    expect(nextSunday('2027-01-06')).toBe('2027-01-10');
  });

  it('counts a salary on its pay day, and on the last day of a shorter month', () => {
    expect(incomeArrivals([salary(1)], '2026-12-27', '2027-01-03')).toEqual([
      { name: 'Salary', amountMinor: 180_000, day: '2027-01-01' },
    ]);
    expect(incomeArrivals([salary(3)], '2027-01-03', '2027-01-10')).toEqual([]);
    expect(incomeArrivals([salary(31)], '2027-02-21', '2027-02-28')[0]!.day).toBe('2027-02-28');
  });

  it('works out what left the account', () => {
    const week = { openingMinor: 150_000, incomeMinor: 0, otherMinor: 0, goalsMinor: 0 };
    expect(moneyOut({ ...week, closingMinor: 121_300, carryMinor: 0 })).toBe(28_700);
    // The salary is due but not there yet: it is still coming, so it was not spent.
    expect(
      moneyOut({ ...week, incomeMinor: 180_000, closingMinor: 121_300, carryMinor: 180_000 }),
    ).toBe(28_700);
  });

  it('shares a week over two months by days and loses nothing', () => {
    expect(splitByMonth(7_001, '2026-12-27', '2027-01-03')).toEqual([
      { day: '2026-12-31', amountMinor: 4_001 },
      { day: '2027-01-03', amountMinor: 3_000 },
    ]);
    expect(splitByMonth(500, '2027-01-03', '2027-01-10')).toEqual([
      { day: '2027-01-10', amountMinor: 500 },
    ]);
  });
});

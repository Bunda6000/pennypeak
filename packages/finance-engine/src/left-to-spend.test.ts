import { describe, expect, it } from 'vitest';
import { goalReserve, leftToSpend } from './left-to-spend.js';

const goal = { monthlyMinor: 20_000, remainingMinor: 108_000, contributedMinor: 0 };
const month = {
  incomeMinor: 240_000,
  spentMinor: 61_760,
  billsPaidMinor: 0,
  billsToPayMinor: 76_900,
  goals: [goal, { ...goal, monthlyMinor: 15_000 }],
};

describe('leftToSpend', () => {
  it('takes spending, unpaid bills and goals off the income', () => {
    expect(leftToSpend(month)).toEqual({
      incomeMinor: 240_000,
      everydayMinor: 61_760,
      billsPaidMinor: 0,
      billsToPayMinor: 76_900,
      goalsMinor: 35_000,
      leftMinor: 66_340,
      everydayBudgetMinor: 128_100,
    });
  });

  it('does not move when a planned bill is paid', () => {
    const paid = leftToSpend({
      ...month,
      spentMinor: 61_760 + 65_000,
      billsPaidMinor: 65_000,
      billsToPayMinor: 11_900,
    });
    expect(paid.leftMinor).toBe(leftToSpend(month).leftMinor);
    expect(paid.everydayMinor).toBe(61_760);
  });

  it('goes below zero when more is promised than comes in', () => {
    expect(leftToSpend({ ...month, incomeMinor: 100_000 }).leftMinor).toBe(-73_660);
  });

  it('refuses more bill payments than spending', () => {
    expect(() => leftToSpend({ ...month, billsPaidMinor: 70_000 })).toThrow(RangeError);
  });
});

describe('goalReserve', () => {
  it('holds back the monthly plan', () => {
    expect(goalReserve(goal)).toBe(20_000);
    expect(goalReserve({ ...goal, remainingMinor: null })).toBe(20_000);
  });
  it('counts what really went in when there is no plan, or when it is more than planned', () => {
    expect(goalReserve({ ...goal, monthlyMinor: null })).toBe(0);
    expect(goalReserve({ ...goal, monthlyMinor: null, contributedMinor: 5_000 })).toBe(5_000);
    expect(goalReserve({ ...goal, contributedMinor: 45_000 })).toBe(45_000);
    expect(goalReserve({ ...goal, contributedMinor: -5_000 })).toBe(20_000);
  });
  it('never holds back more than the goal needed when the month began', () => {
    expect(goalReserve({ ...goal, remainingMinor: 5_000 })).toBe(5_000);
    expect(goalReserve({ ...goal, remainingMinor: 0 })).toBe(0);
  });
  it('stays the same after money went in, also when that finished the goal', () => {
    expect(goalReserve({ ...goal, remainingMinor: 0, contributedMinor: 20_000 })).toBe(20_000);
    expect(goalReserve({ ...goal, remainingMinor: 88_000, contributedMinor: 20_000 })).toBe(20_000);
  });
});

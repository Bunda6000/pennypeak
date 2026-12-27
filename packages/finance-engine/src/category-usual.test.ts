import { describe, expect, it } from 'vitest';
import {
  type CategoryRow,
  type CategoryViewInput,
  categoryViews,
  roundLimit,
  suggestLimit,
  usualMonths,
  usualRest,
} from './category-usual.js';

const row = (categoryId: string, day: string, units: number, sheet = false): CategoryRow => ({
  categoryId,
  day,
  amountMinor: units * 100,
  sheet,
});
const BASE = ['2026-12', '2026-11', '2026-10'];
/** Each month: the first amount by the 17th, the second after it. */
const history = (id: string, before: number, after: number) =>
  BASE.flatMap((m) => [row(id, `${m}-10`, before), row(id, `${m}-25`, after)]);
const view = (rows: CategoryRow[], over: Partial<CategoryViewInput> = {}) =>
  categoryViews({
    rows,
    month: '2027-01',
    day: 17,
    baseMonths: BASE,
    incomeMinor: 18_000_000,
    limits: {},
    ...over,
  })[0]!;

describe('categoryViews', () => {
  const restaurants = history('r', 10_300, 8_500);

  it('compares with the same day of the months before, not with whole months', () => {
    expect(view([...restaurants, row('r', '2027-01-16', 13_900)])).toMatchObject({
      spentMinor: 1_390_000,
      usualByNowMinor: 1_030_000,
      usualMonthMinor: 1_880_000,
      state: 'above',
    });
  });

  it('stays quiet about small differences, and says when it is lower', () => {
    expect(view([...restaurants, row('r', '2027-01-16', 11_000)]).state).toBe('usual');
    // 40% more, but not worth 1% of the income.
    const pharmacy = history('p', 1_000, 1_000);
    expect(view([...pharmacy, row('p', '2027-01-16', 1_400)]).state).toBe('usual');
    expect(view([...restaurants, row('r', '2027-01-16', 5_000)]).state).toBe('below');
  });

  it('has no usual for what is bought once in a while, nor an opinion in the first days', () => {
    const tyres = [row('t', '2026-11-05', 20_000), row('t', '2027-01-08', 20_000)];
    expect(view(tyres)).toMatchObject({ usualMonthMinor: null, state: null });
    expect(view([...restaurants, row('r', '2027-01-02', 9_000)], { day: 4 }).state).toBeNull();
    expect(view([row('r', '2027-01-02', 9_000)], { baseMonths: [] })).toMatchObject({
      usualByNowMinor: null,
      state: null,
    });
  });

  it('spreads a spreadsheet month over its days', () => {
    const sheet = BASE.map((m) => row('g', `${m}-01`, 31_000, true));
    const usual = view([...sheet, row('g', '2027-01-10', 17_000)]).usualByNowMinor!;
    expect(usual).toBe(1_700_000);
  });

  it('follows a limit: within, heading over, over', () => {
    const limits = { r: 1_500_000 };
    const state = (units: number) =>
      view([...restaurants, row('r', '2027-01-16', units)], { limits }).limitState;
    expect(state(7_000)).toBe('within');
    expect(state(13_900)).toBe('heading');
    expect(state(15_001)).toBe('over');
    expect(view([], { limits })).toMatchObject({ spentMinor: 0, limitState: 'within' });
  });
});

describe('usualRest', () => {
  it('is what the rest of the month usually costs', () => {
    const rows = [...history('r', 10_300, 8_500), ...history('g', 20_000, 30_000)];
    expect(usualRest(rows, '2027-01', 17, BASE)).toBe(3_850_000);
    expect(usualRest(rows, '2027-01', 17, [])).toBeNull();
  });
});

describe('usualMonths', () => {
  it('takes the last three usable months of the last six', () => {
    expect(usualMonths('2027-01', () => true)).toEqual(BASE);
    expect(usualMonths('2027-01', (m) => m !== '2026-12')).toEqual([
      '2026-11',
      '2026-10',
      '2026-09',
    ]);
    expect(usualMonths('2027-01', (m) => m < '2026-07')).toEqual([]);
  });
});

describe('suggestLimit', () => {
  it('goes halfway back to the lowest recent month, in a round number', () => {
    expect(suggestLimit(1_880_000, [2_400_000, 1_800_000, 1_450_000, 1_200_000], 18_000_000)).toBe(
      1_500_000,
    );
    expect(roundLimit(4_312_00)).toBe(4_300_00);
  });

  it('suggests nothing when little would be kept or too little is known', () => {
    expect(suggestLimit(280_000, [200_000, 400_000, 250_000], 18_000_000)).toBeNull();
    expect(suggestLimit(1_880_000, [1_880_000], 18_000_000)).toBeNull();
    expect(suggestLimit(null, [1, 2], 0)).toBeNull();
  });
});

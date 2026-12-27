import { describe, expect, it } from 'vitest';
import { evenSplit, splitNow, splitStep, suggestSplit } from './weekly-sort.js';

const part = (categoryId: string, units: number) => ({ categoryId, amountMinor: units * 100 });
const sorted = (categoryId: string, units: number, known = 0) => ({
  ...part(categoryId, units),
  knownMinor: known * 100,
});

describe('splitStep', () => {
  it('is a round amount that fits the total', () => {
    expect([24_800, 8_500, 180, 12].map((units) => splitStep(units * 100) / 100)).toEqual([
      1_000, 500, 10, 1,
    ]);
  });
});

describe('suggestSplit', () => {
  it('keeps the shares of the last week, in round amounts', () => {
    const last = [part('food', 11_000), part('rest', 8_000)];
    expect(suggestSplit(last, 2_000_000, 2_480_000)).toEqual([
      part('food', 14_000),
      part('rest', 10_000),
    ]);
  });

  it('never goes past the total', () => {
    const last = [part('a', 5), part('b', 5)];
    const now = suggestSplit(last, 1_000, 1_500);
    expect(now.reduce((sum, p) => sum + p.amountMinor, 0)).toBeLessThanOrEqual(1_500);
    expect(suggestSplit(last, 0, 1_500)).toEqual([]);
  });
});

describe('evenSplit', () => {
  it('leaves one part not sorted', () => {
    expect(evenSplit(['a', 'b'], 2_480_000)).toEqual([part('a', 8_000), part('b', 8_000)]);
  });
});

describe('splitNow', () => {
  const parts = [sorted('food', 11_000), sorted('rest', 8_000, 500)];

  it('stays as sorted when nothing changed', () => {
    expect(splitNow(parts, new Map([['rest', 50_000]]), 2_480_000)).toEqual([
      part('food', 11_000),
      part('rest', 8_000),
    ]);
  });

  it('takes a receipt out of its own category', () => {
    expect(splitNow(parts, new Map([['rest', 350_000]]), 2_180_000)).toEqual([
      part('food', 11_000),
      part('rest', 5_000),
    ]);
  });

  it('uses up what is not sorted before the others shrink', () => {
    const fuel = (units: number) =>
      new Map([
        ['fuel', units * 100],
        ['rest', 50_000],
      ]);
    expect(splitNow(parts, fuel(5_000), 1_980_000)).toEqual([
      part('food', 11_000),
      part('rest', 8_000),
    ]);
    const small = splitNow(parts, fuel(15_300), 950_000);
    expect(small).toEqual([part('food', 5_500), part('rest', 4_000)]);
    expect(splitNow(parts, fuel(99_999), 0)).toEqual([]);
  });

  it('adds up two parts of one category, as after joining categories', () => {
    expect(splitNow([sorted('a', 10), sorted('a', 5)], new Map(), 5_000)).toEqual([part('a', 15)]);
  });
});

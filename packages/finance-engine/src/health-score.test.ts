import { describe, expect, it } from 'vitest';
import { healthScore } from './health-score.js';

const month = (income: number, expenses: number) => ({ income, expenses });

describe('healthScore', () => {
  it('has no score without a month that had income', () => {
    expect(healthScore({ months: [], savedMinor: 0, goalStatuses: [] }).score).toBeNull();
    expect(
      healthScore({ months: [month(0, 500)], savedMinor: 0, goalStatuses: [] }).score,
    ).toBeNull();
  });

  it('words amounts in units, not hundredths, and gives the numbers beside the words', () => {
    const r = healthScore({
      months: [month(240_000, 60_250), month(240_000, 60_250), month(240_000, 60_250)],
      savedMinor: 144_000,
      goalStatuses: ['on_track', 'behind'],
    });
    const by = Object.fromEntries(r.factors.map((f) => [f.key, f]));
    expect(by.savings_rate!.detail).toContain('income 7,200, spent 1,807.50 over 3 months');
    expect(by.savings_rate!.params).toEqual({
      percent: 75,
      incomeMinor: 720_000,
      spentMinor: 180_750,
      months: 3,
    });
    expect(by.goal_progress!.params).toEqual({ good: 1, total: 2 });
    expect(by.emergency_fund!.params).toEqual({
      covered: 2.4,
      savedMinor: 144_000,
      monthlyMinor: 60_250,
    });
  });

  it('gives full marks for a strong saver', () => {
    const r = healthScore({
      months: [month(100_000, 60_000), month(100_000, 60_000), month(100_000, 60_000)],
      savedMinor: 200_000,
      goalStatuses: ['on_track', 'done'],
    });
    expect(r.score).toBe(100);
    expect(r.label).toBe('excellent');
    expect(r.improvements).toEqual([]);
  });

  it('scores each factor by its stated rule', () => {
    const r = healthScore({
      months: [month(100_000, 90_000), month(100_000, 110_000), month(100_000, 90_000)],
      savedMinor: 100_000,
      goalStatuses: ['behind'],
    });
    const by = Object.fromEntries(r.factors.map((f) => [f.key, f.score]));
    // saved 10,000 of 300,000 = 3.3 % → 3.3/20 = 17 %
    expect(by.savings_rate).toBe(17);
    // spent 96.7 % → (1 − 0.967)/0.2 = 17 %
    expect(by.spending_ratio).toBe(17);
    expect(by.consistency).toBe(67); // 2 of 3 months
    expect(by.goal_progress).toBe(40);
    // monthly spending 96,667 → 1.03 months of 3
    expect(by.emergency_fund).toBe(34);
    expect(r.score).toBe(Math.round((17 * 30 + 17 * 20 + 67 * 15 + 40 * 15 + 34 * 20) / 100));
    expect(r.label).toBe('needs_attention');
    expect(r.improvements).toHaveLength(2);
  });

  it('leaves out factors without data and re-weights the rest', () => {
    const r = healthScore({ months: [month(100_000, 80_000)], savedMinor: 0, goalStatuses: [] });
    expect(r.factors.map((f) => f.key).sort()).toEqual([
      'emergency_fund',
      'savings_rate',
      'spending_ratio',
    ]);
    expect(r.factors.reduce((t, f) => t + f.weight, 0)).toBe(100);
    expect(r.score).toBe(Math.round((100 * 30 + 100 * 20 + 0 * 20) / 70));
  });

  it('never goes below 0 or above 100', () => {
    const r = healthScore({
      months: [month(100, 1_000), month(100, 1_000), month(100, 1_000)],
      savedMinor: 0,
      goalStatuses: ['overdue'],
    });
    expect(r.score).toBe(0);
  });

  describe('next step', () => {
    const base = {
      months: [month(100_000, 80_000), month(100_000, 80_000), month(100_000, 80_000)],
      goalStatuses: [],
    };

    it('suggests a quarter of a month of spending, rounded to 100, with the points it earns', () => {
      const r = healthScore({ ...base, savedMinor: 0 });
      // 80,000 a month → a quarter is 20,000.
      expect(r.nextStep?.kind).toBe('emergency_fund');
      expect(r.nextStep?.amountMinor).toBe(20_000);
      const after = healthScore({ ...base, savedMinor: 20_000 });
      expect(r.nextStep?.points).toBe(after.score! - r.score!);
      expect(r.nextStep!.points).toBeGreaterThan(0);
    });

    it('never asks for more than what is missing for full marks', () => {
      // Three months cost 240,000; 230,000 saved leaves 10,000 to go.
      const r = healthScore({ ...base, savedMinor: 230_000 });
      expect(r.nextStep?.amountMinor).toBe(10_000);
    });

    it('has no step when the emergency fund is full or there is no score', () => {
      expect(healthScore({ ...base, savedMinor: 240_000 }).nextStep).toBeNull();
      expect(healthScore({ months: [], savedMinor: 0, goalStatuses: [] }).nextStep).toBeNull();
    });

    it('has no step when it would not move the score', () => {
      // 238,000 of 240,000 saved: the emergency fund is at 99, the last 2,000 adds under a point.
      const r = healthScore({ ...base, savedMinor: 238_000 });
      expect(r.nextStep).toBeNull();
    });
  });
});

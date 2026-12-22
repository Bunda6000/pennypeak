import type { GoalResponse } from '@pennypeak/shared';
import { describe, expect, it } from 'vitest';
import { cutEffect } from './cutEffect';

const goal = (over: Partial<GoalResponse> = {}): GoalResponse => ({
  id: 'g1',
  name: 'Trip',
  kind: 'target',
  priority: 2,
  archived: false,
  targetMinor: 180_000,
  targetMonth: null,
  monthlyMinor: 20_000,
  savedMinor: 72_000,
  remainingMinor: 108_000,
  progress: 0.4,
  monthsLeft: null,
  requiredMonthlyMinor: null,
  paceMinor: 20_000,
  completionMonth: '2027-05',
  achievability: null,
  status: 'on_track',
  ...over,
});

describe('cutEffect', () => {
  it('works out the year and the finish date before and after', () => {
    const effect = cutEffect(4_800, [goal()], '2026-12');
    expect(effect.yearlyMinor).toBe(57_600);
    // 1,080 ÷ 200 = 6 months; 1,080 ÷ 248 = 5 months; this month is the first.
    expect(effect.goal).toMatchObject({ before: '2027-05', after: '2027-04' });
  });

  it('has no finish before when nothing goes in yet', () => {
    const effect = cutEffect(10_000, [goal({ paceMinor: 0 })], '2026-12');
    expect(effect.goal).toMatchObject({ before: null, after: '2027-10' });
  });

  it('takes the most important unfinished goal, or none', () => {
    const car = goal({ id: 'g2', name: 'Car', priority: 1 });
    expect(cutEffect(1_000, [goal(), car], '2026-12').goal!.name).toBe('Car');
    expect(cutEffect(1_000, [goal({ remainingMinor: 0 })], '2026-12').goal).toBeNull();
  });
});

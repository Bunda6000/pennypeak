import type { CoachNoteResponse } from '@pennypeak/shared';
import { describe, expect, it } from 'vitest';
import { translate } from '../../i18n/translate';
import { goalWords, noteWords, stripWords } from './noteText';

const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) =>
  translate('en', key, params);
const money = (minor: number) => `$${(minor / 100).toLocaleString('en-US')}`;

const under: CoachNoteResponse = {
  month: '2026-12',
  status: 'under',
  plannedMinor: 150_000,
  spentMinor: 40_000,
  expectedMinor: 58_065,
  gapMinor: 18_065,
  monthSharePercent: 39,
  projectedMinor: 103_333,
  projectedLeftMinor: 46_667,
  daysElapsed: 12,
  goal: {
    goalId: 'g1',
    name: 'Emergency fund',
    savedMinor: 315_000,
    targetMinor: 750_000,
    remainingMinor: 435_000,
    paceMinor: 40_000,
    amountMinor: 46_600,
    restMinor: 388_400,
    completionBefore: '2027-10',
    completionAfter: '2027-09',
    monthsBefore: 10.9,
    monthsAfter: 9.7,
    monthsSooner: 1,
  },
};

describe('noteWords', () => {
  it('words an under-pace month with the calculation behind it', () => {
    const words = noteWords(under, t, money, 'December 2026');
    expect(words.headline).toBe('You are $180.65 under your spending pace.');
    expect(words.text).toContain('December 2026 is 39% gone and you have spent 27% of the $1,500');
    expect(words.text).toContain('about $466.67 stays unspent');
    expect(words.calcExpected).toBe(
      '$1,500 × 39% = $580.65 expected so far. You spent $400, so $180.65 under.',
    );
    expect(words.calcProjected).toBe(
      '$400 ÷ 0.39 = $1,033.33 for the month, so $1,500 − $1,033.33 = $466.67 left.',
    );
  });

  it('words an over-pace month', () => {
    const over: CoachNoteResponse = {
      ...under,
      status: 'over',
      spentMinor: 90_000,
      gapMinor: -31_935,
      projectedMinor: 230_769,
      projectedLeftMinor: -80_769,
      goal: null,
    };
    const words = noteWords(over, t, money, 'December 2026');
    expect(words.headline).toBe('You are $319.35 over your spending pace.');
    expect(words.calcExpected).toContain('so $319.35 over.');
    expect(words.calcProjected).toContain('$2,307.69 − $1,500 = $807.69 over.');
  });
});

describe('goalWords', () => {
  it('says how many months sooner and shows both divisions', () => {
    const words = goalWords(under.goal!, t, money);
    expect(words.line).toBe('Put the $466 into your Emergency fund and it is done 1 month sooner');
    expect(words.calc).toBe(
      '$4,350 left ÷ $400 a month = 10.9 months. With it: $3,884 ÷ $400 = 9.7 months.',
    );
  });

  it('handles several months and a goal with no pace', () => {
    expect(goalWords({ ...under.goal!, monthsSooner: 5 }, t, money).line).toContain(
      '5 months sooner',
    );
    const idle = goalWords({ ...under.goal!, monthsSooner: null, monthsBefore: null }, t, money);
    expect(idle.line).toContain('to get it moving');
    expect(idle.calc).toBe('$4,350 left − $466 = $3,884 to go.');
  });
});

describe('stripWords', () => {
  it('leads with the goal when there is one, else with the pace', () => {
    expect(stripWords(under, t, money)).toBe(
      '$466 could bring your Emergency fund 1 month closer.',
    );
    expect(stripWords({ ...under, goal: null }, t, money)).toBe(
      'You are $180.65 under your spending pace.',
    );
    expect(stripWords({ ...under, status: 'on_track', goal: null }, t, money)).toBe(
      'Your spending is right on pace.',
    );
  });
});

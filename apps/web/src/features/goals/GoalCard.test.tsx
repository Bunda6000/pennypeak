import type { GoalResponse } from '@pennypeak/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHOWER_MS } from '../../components/CoinShower';
import { GoalCard } from './GoalCard';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const goal = (over: Partial<GoalResponse> = {}): GoalResponse => ({
  id: 'g1',
  name: 'House',
  kind: 'target_date',
  priority: 2,
  archived: false,
  targetMinor: 12_000_000,
  targetMonth: '2027-10',
  monthlyMinor: null,
  savedMinor: 11_000_000,
  remainingMinor: 1_000_000,
  progress: 0.92,
  monthsLeft: 12,
  requiredMonthlyMinor: 100_000,
  paceMinor: 400_000,
  completionMonth: '2027-02',
  achievability: 90,
  status: 'on_track',
  ...over,
});

const reached = goal({ savedMinor: 12_000_000, remainingMinor: 0, progress: 1, status: 'done' });

const card = (g: GoalResponse) => (
  <ul>
    <GoalCard
      goal={g}
      busy={false}
      open={false}
      onToggle={() => {}}
      onContribute={async () => true}
      onArchive={() => {}}
    />
  </ul>
);

describe('GoalCard coin shower', () => {
  it('plays once when a saved amount takes the goal to reached, then goes away', () => {
    vi.useFakeTimers();
    const { rerender } = render(card(goal()));
    expect(screen.queryByTestId('coin-shower')).toBeNull();

    rerender(card(reached));
    expect(screen.getByTestId('coin-shower')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(SHOWER_MS + 50);
    });
    expect(screen.queryByTestId('coin-shower')).toBeNull();

    rerender(card({ ...reached, name: 'House' }));
    expect(screen.queryByTestId('coin-shower')).toBeNull();
  });

  it('stays quiet for a goal that was already reached when the page opened', () => {
    render(card(reached));
    expect(screen.queryByTestId('coin-shower')).toBeNull();
  });
});

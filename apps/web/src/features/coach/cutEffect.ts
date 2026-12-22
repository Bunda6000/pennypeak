import { shiftMonth } from '@pennypeak/finance-engine';
import type { GoalResponse } from '@pennypeak/shared';

export interface CutEffect {
  yearlyMinor: number;
  goal: {
    name: string;
    savedMinor: number;
    targetMinor: number;
    paceMinor: number;
    /** "YYYY-MM"; null when nothing is being put aside. */
    before: string | null;
    after: string | null;
    /** How many months the drawing needs to show both lines arrive, within reason. */
    months: number;
  } | null;
}

const MOST_MONTHS = 36;

/** The month a goal is reached when `paceMinor` goes in each month, starting this month. */
function finishMonth(remainingMinor: number, paceMinor: number, thisMonth: string): string | null {
  if (paceMinor <= 0) return null;
  return shiftMonth(thisMonth, Math.ceil(remainingMinor / paceMinor) - 1);
}

/**
 * What spending `cutMinor` less a month does: in a year, and for the most important unfinished goal
 * if all of it goes there. Worked out on the screen, so it follows the finger.
 */
export function cutEffect(
  cutMinor: number,
  goals: readonly GoalResponse[],
  thisMonth: string,
): CutEffect {
  const goal = goals
    .filter((g) => !g.archived && g.targetMinor !== null && (g.remainingMinor ?? 0) > 0)
    .sort((a, b) => a.priority - b.priority)[0];
  const yearlyMinor = cutMinor * 12;
  if (!goal) return { yearlyMinor, goal: null };
  const remaining = goal.remainingMinor!;
  const slowest = goal.paceMinor > 0 ? Math.ceil(remaining / goal.paceMinor) : MOST_MONTHS;
  return {
    yearlyMinor,
    goal: {
      name: goal.name,
      savedMinor: goal.savedMinor,
      targetMinor: goal.targetMinor!,
      paceMinor: goal.paceMinor,
      before: finishMonth(remaining, goal.paceMinor, thisMonth),
      after: finishMonth(remaining, goal.paceMinor + cutMinor, thisMonth),
      months: Math.max(3, Math.min(MOST_MONTHS, slowest)),
    },
  };
}

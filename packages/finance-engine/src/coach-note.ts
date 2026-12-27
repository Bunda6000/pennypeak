import { shiftMonth } from './insights.js';
import type { Money } from './money.js';

/** Before this many days of the month have passed, a pace is guesswork and the coach stays quiet. */
export const MIN_DAYS_FOR_NOTE = 5;
/** Spending may drift this share of the plan from the calendar before it counts as under or over pace. */
export const NOTE_TOLERANCE = 0.05;

export type NotePace = 'under' | 'on_track' | 'over';

/** What the note needs to know about one goal. Amounts are in hundredths. */
export interface NoteGoal {
  id: string;
  name: string;
  /** 1 = high, 2 = normal, 3 = low. */
  priority: number;
  savedMinor: Money;
  targetMinor: Money;
  remainingMinor: Money;
  /** What goes in per month at the moment (plan, else recent pace). */
  paceMinor: Money;
  /** "YYYY-MM" the goal finishes at that pace, null without a pace. */
  completionMonth: string | null;
}

export interface NoteInput {
  /** "YYYY-MM". */
  month: string;
  dayOfMonth: number;
  daysInMonth: number;
  plannedMinor: Money;
  spentMinor: Money;
  /** Goals that are not archived or done, with money still to save. */
  goals: readonly NoteGoal[];
}

/** What putting the unspent money into a goal, once, would do. */
export interface NoteGoalLift {
  goalId: string;
  name: string;
  savedMinor: Money;
  targetMinor: Money;
  remainingMinor: Money;
  paceMinor: Money;
  /** The amount to put aside (whole units, never more than what the goal still needs). */
  amountMinor: Money;
  completionBefore: string | null;
  /** Null without a pace: one payment alone does not finish the goal. */
  completionAfter: string | null;
  /** Months to finish at today's pace, one decimal; null without a pace. */
  monthsBefore: number | null;
  /** What the goal still needs after the amount went in. */
  restMinor: Money;
  monthsAfter: number | null;
  /** Whole months sooner, null when the goal has no pace today. */
  monthsSooner: number | null;
}

export interface CoachNote {
  month: string;
  status: NotePace;
  plannedMinor: Money;
  spentMinor: Money;
  /** What the plan allows by now: planned × share of the month gone. */
  expectedMinor: Money;
  /** expected − spent: positive when under pace. */
  gapMinor: Money;
  /** Share of the month gone, in whole percent. */
  monthSharePercent: number;
  /** What the month would come to at this pace: spent ÷ share. */
  projectedMinor: Money;
  /** planned − projected: positive means money left over. */
  projectedLeftMinor: Money;
  daysElapsed: number;
  goal: NoteGoalLift | null;
}

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/**
 * The proactive coach note: is spending ahead of or behind the plan for this point of the month,
 * and if there is money left over at this pace, what would it do for the goal that matters most.
 * Pure arithmetic; the words are written on the screen so they follow the language and currency.
 * Null while there is no plan or too few days to say anything.
 */
export function coachNote(input: NoteInput): CoachNote | null {
  const { month, dayOfMonth, daysInMonth, plannedMinor, spentMinor } = input;
  if (plannedMinor <= 0 || dayOfMonth < MIN_DAYS_FOR_NOTE || daysInMonth <= 0) return null;

  const share = Math.min(1, dayOfMonth / daysInMonth);
  const expectedMinor = Math.round(plannedMinor * share);
  const gapMinor = expectedMinor - spentMinor;
  const projectedMinor = Math.round(spentMinor / share);
  const projectedLeftMinor = plannedMinor - projectedMinor;
  const tolerance = plannedMinor * NOTE_TOLERANCE;
  const status: NotePace =
    gapMinor > tolerance ? 'under' : gapMinor < -tolerance ? 'over' : 'on_track';

  return {
    month,
    status,
    plannedMinor,
    spentMinor,
    expectedMinor,
    gapMinor,
    monthSharePercent: Math.round(share * 100),
    projectedMinor,
    projectedLeftMinor,
    daysElapsed: dayOfMonth,
    goal: status === 'under' ? goalLift(input.goals, projectedLeftMinor, month) : null,
  };
}

/** What an amount left over would do for the goal that matters most. */
export function goalLift(
  goals: readonly NoteGoal[],
  leftMinor: Money,
  month: string,
): NoteGoalLift | null {
  const wholeUnits = Math.floor(leftMinor / 100) * 100;
  if (wholeUnits < 100) return null;
  const goal = [...goals]
    .filter((g) => g.remainingMinor > 0)
    .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))[0];
  if (!goal) return null;

  const amountMinor = Math.min(wholeUnits, goal.remainingMinor);
  const restMinor = goal.remainingMinor - amountMinor;
  // The amount goes in once; after that the goal goes on at its own pace.
  const monthsWith = (minor: Money) => (goal.paceMinor > 0 ? minor / goal.paceMinor : null);
  const monthsBeforeExact = monthsWith(goal.remainingMinor);
  const monthsAfterExact = restMinor === 0 ? 0 : monthsWith(restMinor);
  const monthsSooner =
    monthsBeforeExact === null || monthsAfterExact === null
      ? null
      : Math.ceil(monthsBeforeExact) - Math.ceil(monthsAfterExact);
  if (monthsSooner !== null && monthsSooner < 1) return null;

  return {
    goalId: goal.id,
    name: goal.name,
    savedMinor: goal.savedMinor,
    targetMinor: goal.targetMinor,
    remainingMinor: goal.remainingMinor,
    paceMinor: goal.paceMinor,
    amountMinor,
    completionBefore: goal.completionMonth,
    completionAfter:
      monthsAfterExact === null
        ? null
        : shiftMonth(month, Math.max(0, Math.ceil(monthsAfterExact) - 1)),
    monthsBefore: monthsBeforeExact === null ? null : oneDecimal(monthsBeforeExact),
    restMinor,
    monthsAfter: monthsAfterExact === null ? null : oneDecimal(monthsAfterExact),
    monthsSooner,
  };
}

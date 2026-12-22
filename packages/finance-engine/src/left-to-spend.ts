import { assertMoney, type Money } from './money.js';

/** One goal with a monthly plan, for what it holds back this month. */
export interface GoalPlan {
  /** What is planned to be put aside a month; null when the goal has no plan. */
  monthlyMinor: Money | null;
  /** What the goal still needs now; null for a goal without a target. */
  remainingMinor: Money | null;
  /** What was moved in this month (contributions minus withdrawals), without a starting amount. */
  contributedMinor: Money;
}

export interface LeftToSpendInput {
  /** The month's income, by schedule. */
  incomeMinor: Money;
  /** Everything spent in the month, bill payments included (cash view). */
  spentMinor: Money;
  /** The part of `spentMinor` that paid bills. */
  billsPaidMinor: Money;
  /** This month's bills that are not paid yet, each at what it costs now. */
  billsToPayMinor: Money;
  goals: readonly GoalPlan[];
}

export interface LeftToSpend {
  incomeMinor: Money;
  /** Spending that was not a bill. */
  everydayMinor: Money;
  billsPaidMinor: Money;
  billsToPayMinor: Money;
  /** Held back for goals this month. */
  goalsMinor: Money;
  /** Income minus the four parts above; negative when more is promised than comes in. */
  leftMinor: Money;
  /** What everyday spending may come to this month: income minus bills and goals. */
  everydayBudgetMinor: Money;
}

/**
 * What a goal holds back this month: its monthly plan (never more than it needed when the month
 * began) or what really went in, whichever is more. So moving the planned money changes nothing,
 * and moving more than planned lowers what is left.
 */
export function goalReserve({ monthlyMinor, remainingMinor, contributedMinor }: GoalPlan): Money {
  const movedMinor = Math.max(0, contributedMinor);
  const plannedMinor =
    remainingMinor === null
      ? (monthlyMinor ?? 0)
      : Math.min(monthlyMinor ?? 0, remainingMinor + movedMinor);
  return Math.max(plannedMinor, movedMinor);
}

/**
 * The money still free this month (ADR-063). Bills count whether they are paid or not, so paying a
 * planned bill for its planned amount does not move the number.
 */
export function leftToSpend(input: LeftToSpendInput): LeftToSpend {
  const { incomeMinor, spentMinor, billsPaidMinor, billsToPayMinor, goals } = input;
  assertMoney(incomeMinor, 'income');
  assertMoney(spentMinor, 'spent');
  assertMoney(billsPaidMinor, 'bills paid');
  assertMoney(billsToPayMinor, 'bills to pay');
  if (billsPaidMinor > spentMinor) throw new RangeError('bills paid cannot be more than spent');

  const goalsMinor = goals.reduce((total, goal) => total + goalReserve(goal), 0);
  const everydayMinor = spentMinor - billsPaidMinor;
  const everydayBudgetMinor = incomeMinor - billsPaidMinor - billsToPayMinor - goalsMinor;
  return {
    incomeMinor,
    everydayMinor,
    billsPaidMinor,
    billsToPayMinor,
    goalsMinor,
    leftMinor: everydayBudgetMinor - everydayMinor,
    everydayBudgetMinor,
  };
}

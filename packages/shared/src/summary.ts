/**
 * Cash-view totals of one calendar month, by paid date. Amounts are in hundredths (minor units).
 */
export interface MonthSummaryResponse {
  /** "YYYY-MM". */
  month: string;
  /** Monthly salaries that run in the month plus one-off income received in it. */
  incomeMinor: number;
  /** Everything spent in the month, cash withdrawals included. */
  expensesMinor: number;
  /** Income minus expenses; negative when more was spent than came in. */
  netMinor: number;
  /** Net ÷ income as a fraction (0.25 = 25%); null when there was no income (shown as "—"). */
  savingsRate: number | null;
}

/** What is still free to spend in a month, and the parts it is made of (ADR-063). In hundredths. */
export interface LeftToSpendResponse {
  /** "YYYY-MM". */
  month: string;
  incomeMinor: number;
  /** Spending that was not a bill. */
  everydayMinor: number;
  billsPaidMinor: number;
  /** This month's unpaid bills. Late bills of earlier months are not in here. */
  billsToPayMinor: number;
  /** Held back for goals with a monthly plan. */
  goalsMinor: number;
  /** Income minus the four parts above; can be negative. */
  leftMinor: number;
  /** What everyday spending may come to: income minus bills and goals. */
  everydayBudgetMinor: number;
  spending: SpendingKnownResponse;
}

/** How well the month's everyday spending is known, so the app only judges what it knows (ADR-073). */
export interface SpendingKnownResponse {
  /** `about`: the person gave one rough number. `unknown`: the start of the month is missing. */
  known: 'exact' | 'about' | 'unknown';
  /** Different days this month with everyday spending added, and how many a judgement needs. */
  entryDays: number;
  neededDays: number;
  /** Days since the last thing added; null when nothing was. */
  quietDays: number | null;
}

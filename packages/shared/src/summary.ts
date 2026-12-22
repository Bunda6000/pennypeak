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
}

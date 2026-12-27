import { z } from 'zod';
import { amountMinorSchema } from './transactions.js';

/** One everyday category of a month against its usual and its limit (ADR-075). */
export interface CategorySpendingResponse {
  categoryId: string;
  categoryName: string;
  spentMinor: number;
  usualByNowMinor: number | null;
  usualMonthMinor: number | null;
  state: 'above' | 'below' | 'usual' | null;
  limitMinor: number | null;
  limitState: 'over' | 'heading' | 'within' | null;
  /** Part of the amount comes from a sorted week, so it is about right, not exact. */
  about: boolean;
}

export interface MonthSpendingResponse {
  /** "YYYY-MM". */
  month: string;
  /** The day of the month the comparison is for. */
  day: number;
  daysInMonth: number;
  /** All everyday spending, what is not sorted included; bills are apart. */
  everydayMinor: number;
  unsortedMinor: number;
  /** To open just those expenses; null when there are none. */
  unsortedCategoryId: string | null;
  billsMinor: number;
  /** The whole months "usual" comes from, latest first; empty when there is nothing to compare. */
  usualFrom: string[];
  /** "YYYY-MM-DD": when it can be compared, if the reason is that no whole month is known yet. */
  readyOn: string | null;
  /** What the rest of the month usually costs without bills; null without a comparison. */
  usualRestMinor: number | null;
  /** Biggest first. */
  categories: CategorySpendingResponse[];
}

export interface CategoryHistoryResponse {
  category: CategorySpendingResponse;
  month: string;
  day: number;
  daysInMonth: number;
  /** The five months before and this one, oldest first. */
  months: { month: string; amountMinor: number }[];
  /** A limit worth trying; null when there is one, or nothing to gain. */
  suggestedLimitMinor: number | null;
}

/** `null` takes the limit away. */
export const categoryLimitSchema = z.object({ limitMinor: amountMinorSchema.nullable() }).strict();
export type CategoryLimitData = z.output<typeof categoryLimitSchema>;

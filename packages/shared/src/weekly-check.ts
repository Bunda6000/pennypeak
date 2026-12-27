import { z } from 'zod';
import { MAX_BALANCE_MINOR } from './balance-check-ins.js';
import { amountMinorSchema, isoDateSchema } from './transactions.js';

/** The category (and its group) of spending that nobody has said anything about yet. */
export const UNSORTED_CATEGORY = 'Not sorted yet';

/** What the person said about a balance that did not fit. */
const reasonSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('money'), amountMinor: amountMinorSchema }).strict(),
  z.object({ kind: z.literal('bill'), id: z.uuid() }).strict(),
  /** The next salary is here before its pay day. */
  z.object({ kind: z.literal('early') }).strict(),
  z.object({ kind: z.literal('unknown') }).strict(),
]);

/**
 * "How much is in your account now?" (ADR-074). When something has to be asked first, nothing is
 * saved and the answer is sent again together with this.
 */
export const saveWeeklyCheckSchema = z
  .object({
    balanceMinor: z.number().int().min(-MAX_BALANCE_MINOR).max(MAX_BALANCE_MINOR),
    today: isoDateSchema.optional(),
    /** Correct the last check instead of making a new one. */
    change: z.boolean().optional(),
    reason: reasonSchema.optional(),
    /** Has the salary that was due arrived? */
    salaryArrived: z.boolean().optional(),
    /** Is the money put into goals still in this account? Remembered. */
    goalsInAccount: z.boolean().optional(),
  })
  .strict();
export type SaveWeeklyCheckData = z.output<typeof saveWeeklyCheckSchema>;

export type WeeklyQuestion =
  | {
      kind: 'more';
      excessMinor: number;
      /** Bills marked as paid in this time that could explain it. */
      bills: { id: string; name: string; amountMinor: number }[];
      /** A salary due within a week that could explain it. */
      early: { name: string; amountMinor: number } | null;
    }
  | { kind: 'salary'; name: string; amountMinor: number }
  | { kind: 'goals'; amountMinor: number };

/** How a week's spending was worked out: the first rows minus the others is `spentMinor`. */
export interface WeeklyResult {
  fromDay: string;
  day: string;
  openingMinor: number;
  incomeMinor: number;
  otherMinor: number;
  goalsMinor: number;
  bills: { name: string; amountMinor: number }[];
  /** Above 0: a salary still to arrive. Below 0: a bill still to leave. */
  carryMinor: number;
  closingMinor: number;
  /** What the person changed by hand afterwards. */
  correctionMinor: number;
  /** Everyday spending; null when the week could not be explained. */
  spentMinor: number | null;
  /** The part of it that no expense explains yet. */
  unsortedMinor: number;
}

/** One week to sort: "Where did it go?" (ADR-076). */
export interface WeekToSort {
  fromDay: string;
  day: string;
  /** What no receipt or bill explains. */
  totalMinor: number;
  /** Everyday spending of the week that was added one by one; not in the total. */
  knownMinor: number;
  /**
   * `last`: filled in like the last sorted week. `ask`: the same split was kept too often, so the
   * amounts are empty. `first`: nothing was sorted before.
   */
  start: 'last' | 'ask' | 'first';
  split: { categoryId: string; amountMinor: number }[];
}

export interface WeeksToSortResponse {
  /** Newest first. */
  weeks: WeekToSort[];
  /** A few everyday categories to offer first. */
  common: string[];
  /** Every category that can be chosen; bills and "Not sorted yet" are left out. */
  categories: { id: string; name: string; group: string }[];
}

export const sortWeekSchema = z
  .object({
    day: isoDateSchema,
    split: z
      .array(z.object({ categoryId: z.uuid(), amountMinor: amountMinorSchema }).strict())
      .max(30)
      .refine((parts) => new Set(parts.map((p) => p.categoryId)).size === parts.length, {
        message: 'Each category only once',
      }),
  })
  .strict();
export type SortWeekData = z.output<typeof sortWeekSchema>;

export interface WeeklyCheckResponse {
  /** The person checks weekly: there was a check in the last four weeks. */
  active: boolean;
  /** It is time for the next one. */
  due: boolean;
  last: { day: string; balanceMinor: number } | null;
  /** The last week, when there is one. */
  result: WeeklyResult | null;
  /** The next Sunday to ask again. */
  nextOn: string;
}

export type SaveWeeklyCheckResponse =
  { status: 'ask'; question: WeeklyQuestion } | { status: 'saved'; check: WeeklyCheckResponse };

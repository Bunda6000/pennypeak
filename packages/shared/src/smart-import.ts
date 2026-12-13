import { z } from 'zod';
import {
  amountMinorSchema,
  isoDateSchema,
  MAX_NOTE_LENGTH,
  TRANSACTION_KINDS,
} from './transactions.js';

/** What a learned rule says about a merchant: which category its expenses go to, or "this is income". */
export const MERCHANT_RULE_TYPES = ['expense', 'income'] as const;
export type MerchantRuleType = (typeof MERCHANT_RULE_TYPES)[number];

export const MAX_RULE_KEY_LENGTH = 80;
export const MAX_COMMIT_EXPENSES = 1000;
export const MAX_COMMIT_INCOMES = 500;
export const MAX_COMMIT_RULES = 1000;

export interface MerchantRuleResponse {
  /** The merchant as the app recognises it: lower case, digits and long numbers removed. */
  key: string;
  type: MerchantRuleType;
  /** Expense rules only. */
  categoryId: string | null;
  /** How many times the user confirmed it. */
  hits: number;
}

export interface MerchantRulesResponse {
  rules: MerchantRuleResponse[];
}

const noteSchema = z.string().trim().max(MAX_NOTE_LENGTH).optional();

export const commitImportSchema = z.object({
  expenses: z
    .array(
      z.object({
        categoryId: z.uuid('Choose a category'),
        amountMinor: amountMinorSchema,
        occurredOn: isoDateSchema,
        note: noteSchema,
        kind: z.enum(TRANSACTION_KINDS).optional(),
      }),
    )
    .max(MAX_COMMIT_EXPENSES)
    .default([]),
  incomes: z
    .array(
      z.object({
        name: z.string().trim().min(1, 'Enter a name').max(60),
        amountMinor: amountMinorSchema,
        receivedOn: isoDateSchema,
      }),
    )
    .max(MAX_COMMIT_INCOMES)
    .default([]),
  /** What the user decided, so the next import needs fewer questions. */
  rules: z
    .array(
      z.object({
        key: z.string().trim().min(2).max(MAX_RULE_KEY_LENGTH),
        type: z.enum(MERCHANT_RULE_TYPES),
        categoryId: z.uuid().nullable().optional(),
      }),
    )
    .max(MAX_COMMIT_RULES)
    .default([]),
});

export type CommitImportInput = z.input<typeof commitImportSchema>;
export type CommitImportData = z.output<typeof commitImportSchema>;

export interface CommitImportResponse {
  expensesAdded: number;
  incomesAdded: number;
  /** Entries that were already saved (same day, amount and note) and so were not added again. */
  skipped: number;
  rulesSaved: number;
}

/** Asking an AI model about shop names the app could not place (ADR-057). Names only. */
export const MAX_CLASSIFY_NAMES = 300;
export const MAX_CLASSIFY_NAME_LENGTH = 80;

export const classifyNamesSchema = z.object({
  names: z
    .array(z.string().trim().min(1).max(MAX_CLASSIFY_NAME_LENGTH))
    .min(1)
    .max(MAX_CLASSIFY_NAMES),
});
export type ClassifyNamesData = z.infer<typeof classifyNamesSchema>;

export interface AiStatusResponse {
  /** False until the owner sets the provider key on the API; then the screens may offer it. */
  available: boolean;
}

export interface ClassifyNamesResponse {
  available: boolean;
  /** True when the provider could not be reached or answered badly; nothing was suggested. */
  failed: boolean;
  /** One entry per name the model placed; names it could not place are left out. */
  suggestions: { name: string; categoryId: string }[];
}

/**
 * Asking an AI model which column is which in a bank file it does not recognise (ADR-059).
 * Only column headings and the share of date-like, money-like and text cells go out: never a
 * name, an amount, a date or an account number from the file.
 */
export const MAX_LAYOUT_COLUMNS = 60;

export const layoutColumnSchema = z.object({
  index: z.number().int().min(0).max(999),
  heading: z.string().trim().max(60),
  dates: z.number().min(0).max(1),
  money: z.number().min(0).max(1),
  text: z.number().min(0).max(1),
});

export const detectLayoutSchema = z.object({
  columns: z.array(layoutColumnSchema).min(1).max(MAX_LAYOUT_COLUMNS),
});
export type DetectLayoutData = z.infer<typeof detectLayoutSchema>;

/** Column numbers (as given in the request), or -1 for "not in this file". */
export interface LayoutGuess {
  date: number;
  description: number;
  amount: number;
  debit: number;
  credit: number;
}

export interface DetectLayoutResponse {
  available: boolean;
  failed: boolean;
  layout: LayoutGuess | null;
}

/** Unclear receipts the AI may be asked about, per person per day (a plan setting later). */
export const BILL_AI_DAILY_LIMIT = 3;
export const MAX_BILL_TEXT = 4000;

/** Long digit runs (card, account and ID numbers) are hidden before any receipt text leaves. */
export function maskLongNumbers(text: string): string {
  return text.replace(/\d{6,}/g, (run) => '#'.repeat(run.length));
}

export const readBillSchema = z.object({
  text: z.string().trim().min(8).max(MAX_BILL_TEXT),
  /** The person's own calendar day, which decides when the daily count starts over. */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type ReadBillData = z.infer<typeof readBillSchema>;

export interface BillGuess {
  merchant: string | null;
  /** The total in whole units with a dot for decimals, such as 1240.5. */
  total: number | null;
  /** "YYYY-MM-DD" */
  date: string | null;
}

export interface ReadBillResponse {
  available: boolean;
  /** True when the provider could not be reached or answered badly; it did not use up a check. */
  failed: boolean;
  /** True when today's checks are already used; nothing was sent. */
  limitReached: boolean;
  /** Checks left today after this one. */
  left: number;
  limit: number;
  guess: BillGuess | null;
}

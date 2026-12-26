import { z } from 'zod';
import { MAX_BULK_PAY } from './bills.js';
import { amountMinorSchema, isoDateSchema } from './transactions.js';

/** What an email turned out to be. */
export type InboxEmailKind = 'invoice' | 'payment' | 'unknown';

/**
 * What confirming an email will do:
 * - `update_bill`: an invoice fills in the amount of the planned bill it belongs to.
 * - `new_bill`: an invoice with no planned bill becomes a new planned bill, not paid yet. When the
 *   email does not say when it is due (`dueDate` is null), the person says so when confirming.
 * - `paid_match`: a payment matches a planned bill and the amount agrees; the bill is marked paid.
 * - `paid_differs`: a payment matches a planned bill but the amount is different; needs a look.
 * - `add_expense`: a payment with no planned bill is added as an expense.
 * - `review`: not enough was read to decide; the person picks the bill or ignores it.
 */
export type InboxOutcome =
  'update_bill' | 'new_bill' | 'paid_match' | 'paid_differs' | 'add_expense' | 'review';

/** One invoice a payment confirmation says was paid. */
export interface InboxPaidItem {
  reference: string;
  amountMinor: number | null;
  /** "YYYY-MM" when the email says which month the invoice was for. */
  period: string | null;
}

/** An amount in another currency than the person's own, and how it was converted. */
export interface ForeignAmount {
  /** ISO code, such as "USD". */
  currency: string;
  /** What the email says, in hundredths of that currency. */
  amountMinor: number;
  /** What one unit was worth in the person's currency; null when no rate was found. */
  rate: number | null;
  /** The day of the rate, "YYYY-MM-DD". */
  rateDay: string | null;
}

/** An email waiting for the person to confirm what it means. Only what was read is kept, never the email text. */
export interface InboxItemResponse {
  id: string;
  receivedAt: string;
  from: string;
  /** What to call the sender, and the bill made from this email: "EVN". */
  name: string;
  subject: string;
  kind: InboxEmailKind;
  /** Who sent it when the app knows the sender's layout ("vodovod", "telekom"), else "generic". */
  sender: string;
  /** In the person's own currency; null when it was not read or could not be converted. */
  amountMinor: number | null;
  /** Set when the email is in another currency. */
  foreign: ForeignAmount | null;
  /** Invoices: the last day to pay, "YYYY-MM-DD". */
  dueDate: string | null;
  /** The two days it could be, when the bill writes it like "01/08/2027" and nothing says which. */
  dayOptions: string[];
  /** Payments: the day it was paid, "YYYY-MM-DD". */
  paidOn: string | null;
  /** The number on the invoice that identifies it. */
  reference: string | null;
  hasInterest: boolean;
  paidItems: InboxPaidItem[];
  /** Unpaid bills this email probably belongs to: found by invoice number, or by a sender seen before. */
  suggestedBillIds: string[];
  /** What confirming will do (see `InboxOutcome`). */
  outcome: InboxOutcome;
  /** Payments that match a planned bill: what the plan says it costs, to compare with the amount paid. */
  plannedAmountMinor: number | null;
  /** For a new bill: whether it is thought to come every month. The person can change it. */
  everyMonth: boolean;
  /** Offer "apply automatically next time": it is clear what the email means. */
  canTrust: boolean;
  /** PennyPeak could not read it, and AI can be asked to. */
  aiOffer: boolean;
  /** The amount and dates come from AI: the person checks and can correct them. */
  readByAi: boolean;
}

/** Something an email of a trusted sender did without asking, which can be undone. */
export interface AutomaticItemResponse {
  /** The email's id. */
  id: string;
  name: string;
  /** In the person's own currency. */
  amountMinor: number | null;
  did: 'planned' | 'updated' | 'paid' | 'expense';
  /** The day the bill is due, or the day it was paid, "YYYY-MM-DD". */
  day: string | null;
}

/** How long something applied automatically can be undone from the Review inbox. */
export const UNDO_DAYS = 30;

/** What the person needs to finish setting up forwarding: a code to type in, or a page to open. */
export interface ForwardingConfirmationResponse {
  id: string;
  /** "Gmail", or the provider's site such as "yahoo.com". */
  provider: string;
  code: string | null;
  link: string | null;
}

/** Bill emails AI may read, per person per day. */
export const EMAIL_AI_DAILY_LIMIT = 10;

/**
 * What came of asking AI to read an email: `same` is a bill that is already here, `limit` that today's
 * are used up, `gone` that the email service no longer has the email.
 */
export type EmailAiResult = 'read' | 'nothing' | 'same' | 'limit' | 'failed' | 'gone';
export type ReadWithAiResponse = InboxResponse & { result: EmailAiResult };

export interface InboxResponse {
  items: InboxItemResponse[];
  /** The address to forward bills to; null while the server cannot receive email. */
  address: string | null;
  /** True once a bill has arrived at that address. */
  forwardingInUse: boolean;
  /** A mail provider asks the person to confirm the address before it forwards to it. */
  confirmation: ForwardingConfirmationResponse | null;
  /** What was applied without asking in the last `UNDO_DAYS` days, newest first. */
  automatic: AutomaticItemResponse[];
  /** Senders whose emails are applied without asking. */
  trustedSenders: string[];
}

/** An email pasted into the app by hand, for the person's own account. */
export const pasteEmailSchema = z.object({
  from: z.string().trim().max(300).default(''),
  subject: z.string().trim().max(300).default(''),
  text: z.string().min(1, 'Paste the email text').max(200_000),
});
export type PasteEmailData = z.output<typeof pasteEmailSchema>;

/** What the email service sends to PennyPeak for every forwarded email. */
export const inboundEmailSchema = z.object({
  to: z.string().trim().min(1).max(500),
  from: z.string().trim().max(500).default(''),
  subject: z.string().trim().max(500).default(''),
  text: z.string().max(500_000).optional(),
  html: z.string().max(2_000_000).optional(),
});
export type InboundEmailData = z.output<typeof inboundEmailSchema>;

/**
 * Confirm an email. `billIds` is optional: left out, PennyPeak does what the email says on its own
 * (see `InboxOutcome`); given, the person chose the bills. An invoice belongs to exactly one.
 */
export const confirmInboxSchema = z.object({
  billIds: z
    .array(z.uuid('Choose bills from the list'))
    .max(MAX_BULK_PAY)
    .refine((ids) => new Set(ids).size === ids.length, 'Each bill only once')
    .default([]),
  /** A new planned bill whose email did not say when it is due. */
  dueDate: isoDateSchema.optional(),
  /** A payment whose email could mean two days: the one it was paid on. */
  paidOn: isoDateSchema.optional(),
  /** The amount in the person's own currency, when they corrected a converted one or typed it in. */
  amountMinor: amountMinorSchema.optional(),
  /** A new planned bill: whether it comes every month. */
  everyMonth: z.boolean().optional(),
  /** Apply emails from this sender automatically from now on. */
  trustSender: z.boolean().optional(),
});
export type ConfirmInboxData = z.output<typeof confirmInboxSchema>;

/** Stop applying a sender's emails automatically. */
export const untrustSenderSchema = z.object({ from: z.string().trim().min(1).max(300) });
export type UntrustSenderData = z.output<typeof untrustSenderSchema>;

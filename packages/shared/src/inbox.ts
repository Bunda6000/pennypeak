import { z } from 'zod';
import { MAX_BULK_PAY } from './bills.js';

/** What an email turned out to be. */
export type InboxEmailKind = 'invoice' | 'payment' | 'unknown';

/** One invoice a payment confirmation says was paid. */
export interface InboxPaidItem {
  reference: string;
  amountMinor: number | null;
  /** "YYYY-MM" when the email says which month the invoice was for. */
  period: string | null;
}

/** An email waiting for the person to confirm what it means. Only what was read is kept, never the email text. */
export interface InboxItemResponse {
  id: string;
  receivedAt: string;
  from: string;
  subject: string;
  kind: InboxEmailKind;
  /** Who sent it when the app knows the sender's layout ("vodovod", "telekom"), else "generic". */
  sender: string;
  amountMinor: number | null;
  /** Invoices: the last day to pay, "YYYY-MM-DD". */
  dueDate: string | null;
  /** Payments: the day it was paid, "YYYY-MM-DD". */
  paidOn: string | null;
  /** The number on the invoice that identifies it. */
  reference: string | null;
  hasInterest: boolean;
  paidItems: InboxPaidItem[];
  /** Unpaid bills this email probably belongs to: found by invoice number, or by a sender seen before. */
  suggestedBillIds: string[];
  /** Offer "apply automatically next time": confirmed from this sender several times and a bill matches. */
  canTrust: boolean;
}

export interface InboxResponse {
  items: InboxItemResponse[];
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

/** The bills the person confirmed the email belongs to. An invoice belongs to exactly one. */
export const confirmInboxSchema = z.object({
  billIds: z
    .array(z.uuid('Choose bills from the list'), { error: 'Choose at least one bill' })
    .min(1, 'Choose at least one bill')
    .max(MAX_BULK_PAY)
    .refine((ids) => new Set(ids).size === ids.length, 'Each bill only once'),
  /** Apply emails from this sender automatically from now on. */
  trustSender: z.boolean().optional(),
});
export type ConfirmInboxData = z.output<typeof confirmInboxSchema>;

/** Stop applying a sender's emails automatically. */
export const untrustSenderSchema = z.object({ from: z.string().trim().min(1).max(300) });
export type UntrustSenderData = z.output<typeof untrustSenderSchema>;

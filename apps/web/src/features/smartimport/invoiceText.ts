import { NO_PLACE, readEmail } from '@pennypeak/shared';
import { type ReadBill, readBillText } from './billText';
import type { ScanPlace } from './receiptMoney';

export interface ReadInvoice extends ReadBill {
  /** The invoice number, when the text has one. */
  reference: string | null;
  /** The last day to pay, "YYYY-MM-DD". */
  dueDate: string | null;
  /** True when the text looks like an invoice (a number or due date was found) rather than a shop receipt. */
  isInvoice: boolean;
}

/**
 * Reads a utility or other invoice (photo or PDF text). The labelled "amount due", due date and
 * invoice number come from the same reader the email inbox uses; the shop-receipt reader still
 * supplies the company name and a fallback date and amount. A receipt, which has no invoice number
 * or due date, is read exactly as before.
 */
export function readInvoiceText(
  text: string,
  place: ScanPlace = { ...NO_PLACE, trip: null },
): ReadInvoice {
  const receipt = readBillText(text, place);
  const invoice = readEmail({ from: '', subject: 'invoice', text }, place);
  const isInvoice =
    invoice.reference !== null || invoice.dueDate !== null || invoice.dueOptions.length > 0;
  const due = invoice.amountMinor === null ? null : invoice.amountMinor / 100;
  return {
    ...receipt,
    amount: isInvoice ? (due ?? receipt.amount) : receipt.amount,
    reference: invoice.reference,
    dueDate: invoice.dueDate,
    isInvoice,
    // An invoice's labelled "amount due" is not a guess.
    amountDoubt: isInvoice ? false : receipt.amountDoubt,
  };
}

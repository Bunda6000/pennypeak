import { NO_PLACE, type ReaderPlace } from './country.js';
import { type PaidItem, readEmail, type ReadEmail } from './bill-reader.js';

/**
 * Many companies send a bill as a PDF, with an email that says little more than "your invoice is
 * attached". These combine what the email says with what its PDFs say.
 */

export interface AttachedBill {
  fileName: string;
  text: string;
}

/** File names and subjects that say "this is a bill", in the languages bills arrive in. */
const BILL_NAME =
  /invoice|\bbill|statement|receipt|фактур|сметк|потврд|faktur|smetk|racun|račun|rechnung|facture|re[cç]u\b/i;

export const looksLikeBillName = (name: string): boolean => BILL_NAME.test(name);

/** True when the email alone does not say what is owed and by when, so its PDFs are worth opening. */
export function needsAttachment(email: ReadEmail): boolean {
  return (
    email.kind === 'unknown' ||
    email.amountMinor === null ||
    (email.kind === 'invoice' && email.dueDate === null)
  );
}

/** Reads the text of one PDF. A document that says when to pay by is a bill, whatever else it says. */
export function readAttachment(
  { fileName, text }: AttachedBill,
  place: ReaderPlace = NO_PLACE,
): ReadEmail {
  const asInvoice = readEmail({ from: '', subject: 'invoice', text }, place);
  if (asInvoice.dueDate || asInvoice.dueOptions.length > 0) return asInvoice;
  const asNamed = readEmail({ from: '', subject: fileName.replace(/[_-]+/g, ' '), text }, place);
  return asNamed.kind === 'payment' ? asNamed : asInvoice;
}

/** Enough to stand alone as a bill or receipt: an amount, and what it is for or when it is due. */
const complete = (read: ReadEmail): boolean =>
  read.amountMinor !== null &&
  Boolean(
    read.dueDate ||
    read.dueOptions.length > 0 ||
    read.reference ||
    read.kind === 'payment' ||
    read.customerRef,
  );

/** What the email says wins; the PDF fills in what it leaves out. */
function fill(email: ReadEmail, pdf: ReadEmail): ReadEmail {
  const base = {
    ...email,
    amountMinor: email.amountMinor ?? pdf.amountMinor,
    // The currency belongs to its amount; the same amount in the PDF may say it when the email does not.
    currency:
      email.amountMinor === null || (!email.currency && email.amountMinor === pdf.amountMinor)
        ? pdf.currency
        : email.currency,
    customerRef: email.customerRef ?? pdf.customerRef,
    billType: email.billType ?? pdf.billType,
  };
  if (email.kind === 'payment') {
    // The number of the paid invoice finds the planned bill.
    const paid: PaidItem[] =
      email.paid.length === 0 && pdf.reference
        ? [{ reference: pdf.reference, amountMinor: pdf.amountMinor, period: null }]
        : email.paid;
    const paidOn = email.paidOn ?? pdf.paidOn;
    const paidOptions = paidOn ? [] : [email.paidOptions, pdf.paidOptions].find((o) => o.length);
    return { ...base, paid, paidOn, paidOptions: paidOptions ?? [] };
  }
  // The PDF may write out a day that the email only gives in numbers.
  const dueDate = email.dueDate ?? pdf.dueDate;
  const dueOptions = dueDate ? [] : [email.dueOptions, pdf.dueOptions].find((o) => o.length);
  return {
    ...base,
    dueDate,
    dueOptions: dueOptions ?? [],
    reference: email.reference ?? pdf.reference,
    hasInterest: email.hasInterest || pdf.hasInterest,
  };
}

/**
 * The bills in an email together with its PDFs: usually one, several when each PDF is a bill of its
 * own. An email that is not about a bill, with PDFs that are not either, comes back as it was.
 */
export function readWithAttachments(
  email: ReadEmail,
  attached: AttachedBill[],
  place: ReaderPlace = NO_PLACE,
): ReadEmail[] {
  const pdfs = attached.map((a) => readAttachment(a, place)).filter(complete);
  if (pdfs.length === 0) return [email];

  if (email.amountMinor === null && email.kind !== 'payment') {
    const bills = new Map<string, ReadEmail>();
    for (const pdf of pdfs) {
      const key = pdf.reference ?? `${pdf.amountMinor}/${pdf.dueDate}`;
      if (!bills.has(key)) bills.set(key, pdf);
    }
    if (bills.size > 1) return [...bills.values()].map((b) => ({ ...b, sender: email.sender }));
  }
  const best = pdfs.find((p) => p.kind === email.kind) ?? pdfs[0]!;
  if (email.kind === 'unknown') return [{ ...best, sender: email.sender }];
  return [fill(email, best)];
}

import { parseAmount } from './bankStatement';

const KEY = 'pp.aiBill';

/** The person's choice about AI help with unclear receipts: on, off, or not asked yet. */
export type BillAiChoice = 'on' | 'off' | null;

export function readBillAiChoice(): BillAiChoice {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'on' || value === 'off' ? value : null;
  } catch {
    return null;
  }
}

export function writeBillAiChoice(choice: 'on' | 'off'): void {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Without storage the question is simply asked again next time.
  }
}

/** Which of the three fields the reader could not find. */
export interface Unsure {
  merchant: boolean;
  amount: boolean;
  day: boolean;
}

/** A shop name with digits inside its words ("не3б3е35") is OCR noise, not a name. */
function looksGarbled(merchant: string): boolean {
  const words = merchant.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.some((w) => /\p{L}\p{N}|\p{N}\p{L}/u.test(w))) return true;
  return !words.some((w) => /^\p{L}{3,}$/u.test(w));
}

/** The biggest amount printed with cents ("623,00"); receipts print the total as their biggest. */
function biggestAmount(text: string): number {
  const withoutDates = text.replace(/\d{1,4}[./-]\d{1,2}[./-]\d{2,4}/g, ' ');
  let biggest = 0;
  for (const m of withoutDates.matchAll(/\d[\d\s]{0,9}[.,]\d{2}(?!\d)/g)) {
    const value = parseAmount(m[0].replace(/\s+/g, ''));
    if (value !== null && value > biggest) biggest = value;
  }
  return biggest;
}

/**
 * A field is unsure when the reader found nothing for it, found something that cannot be right
 * (a name with digits inside, a total far below the biggest amount on the bill) or a date after
 * today. Pass the bill's text to also catch a total that is far too small.
 */
export function unsureOf(
  bill: {
    merchant: string;
    amount: number | null;
    date: string | null;
    dateOptions?: string[];
    amountDoubt?: boolean;
  },
  today: string,
  text = '',
): Unsure {
  return {
    merchant: bill.merchant.trim() === '' || looksGarbled(bill.merchant),
    amount:
      bill.amount === null ||
      bill.amountDoubt === true ||
      (text !== '' && biggestAmount(text) > bill.amount * 2),
    // Two possible days are a question for the person, not for the AI.
    day: bill.dateOptions?.length ? false : bill.date === null || bill.date > today,
  };
}

export const anyUnsure = (u: Unsure) => u.merchant || u.amount || u.day;

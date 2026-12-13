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

/** A field is unsure when the reader found nothing for it (or a date after today). */
export function unsureOf(
  bill: { merchant: string; amount: number | null; date: string | null },
  today: string,
): Unsure {
  return {
    merchant: bill.merchant.trim() === '',
    amount: bill.amount === null,
    day: bill.date === null || bill.date > today,
  };
}

export const anyUnsure = (u: Unsure) => u.merchant || u.amount || u.day;

import type { PushLanguage } from '@pennypeak/shared';
import type { BillRecord } from '../bills/bills.repository.js';
import type { PushMessage } from './push.sender.js';
import { formatPushMoney } from './push-text.js';

/** What arrived, and what was done with it without asking (null: it waits for review). */
export interface ArrivedBill {
  did: 'planned' | 'updated' | 'paid' | 'expense' | null;
  payment: boolean;
  name: string;
  /** Null when it was not read or could not be converted. */
  amountMinor: number | null;
  dueDate: string | null;
}

const LOCALE: Record<PushLanguage, string> = { en: 'en-GB', mk: 'mk', de: 'de', fr: 'fr' };

interface Words {
  billToReview: string;
  paymentToReview: string;
  planned: string;
  paid: string;
  expense: string;
  due: string;
  checkOrUndo: string;
  dueToday: string;
  dueIn: string;
  on: string;
  more: string;
}

const WORDS: Record<PushLanguage, Words> = {
  en: {
    billToReview: 'New bill to review',
    paymentToReview: 'New payment to review',
    planned: 'Bill added to your plan',
    paid: 'Bill marked as paid',
    expense: 'Expense added',
    due: 'due {day}',
    checkOrUndo: 'Tap to check or undo.',
    dueToday: 'Due today',
    dueIn: 'Due in {n} days',
    on: 'on {day}',
    more: 'and {n} more',
  },
  mk: {
    billToReview: 'Нова сметка за преглед',
    paymentToReview: 'Ново плаќање за преглед',
    planned: 'Сметката е додадена во планот',
    paid: 'Сметката е означена како платена',
    expense: 'Додаден е трошок',
    due: 'рок {day}',
    checkOrUndo: 'Допрете за да проверите или поништите.',
    dueToday: 'Рокот е денес',
    dueIn: 'Рок за {n} дена',
    on: 'на {day}',
    more: 'и уште {n}',
  },
  de: {
    billToReview: 'Neue Rechnung zu prüfen',
    paymentToReview: 'Neue Zahlung zu prüfen',
    planned: 'Rechnung zum Plan hinzugefügt',
    paid: 'Rechnung als bezahlt markiert',
    expense: 'Ausgabe hinzugefügt',
    due: 'fällig am {day}',
    checkOrUndo: 'Tippe, um zu prüfen oder rückgängig zu machen.',
    dueToday: 'Heute fällig',
    dueIn: 'Fällig in {n} Tagen',
    on: 'am {day}',
    more: 'und {n} weitere',
  },
  fr: {
    billToReview: 'Nouvelle facture à vérifier',
    paymentToReview: 'Nouveau paiement à vérifier',
    planned: 'Facture ajoutée à votre plan',
    paid: 'Facture marquée comme payée',
    expense: 'Dépense ajoutée',
    due: 'échéance le {day}',
    checkOrUndo: 'Touchez pour vérifier ou annuler.',
    dueToday: 'À payer aujourd’hui',
    dueIn: 'À payer dans {n} jours',
    on: 'le {day}',
    more: 'et {n} de plus',
  },
};

const fill = (text: string, key: string, value: string | number) =>
  text.replace(`{${key}}`, String(value));

/** "8 January". */
const dayText = (day: string, language: PushLanguage) =>
  new Intl.DateTimeFormat(LOCALE[language], {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

/** "EVN, MKD 3,695, due 8 January". Opens the Review inbox, where it can be confirmed or undone. */
export function arrivedMessage(
  bill: ArrivedBill,
  currency: string,
  language: PushLanguage,
): PushMessage {
  const words = WORDS[language];
  const title = {
    planned: words.planned,
    updated: words.planned,
    paid: words.paid,
    expense: words.expense,
    review: bill.payment ? words.paymentToReview : words.billToReview,
  }[bill.did ?? 'review'];
  const what = [
    bill.name,
    bill.amountMinor === null ? null : formatPushMoney(bill.amountMinor, currency, language),
    bill.payment || !bill.dueDate ? null : fill(words.due, 'day', dayText(bill.dueDate, language)),
  ]
    .filter(Boolean)
    .join(', ');
  return {
    title,
    body: bill.did ? `${what}. ${words.checkOrUndo}` : what,
    url: '/inbox',
    urgent: true,
  };
}

/** One notification for all the bills due on the same day. */
export function dueMessage(
  bills: BillRecord[],
  days: number,
  currency: string,
  language: PushLanguage,
): PushMessage {
  const words = WORDS[language];
  const named = bills
    .slice(0, 3)
    .map(
      (b) =>
        `${b.obligationName}, ${formatPushMoney(b.actualAmountMinor ?? b.expectedAmountMinor, currency, language)}`,
    );
  if (bills.length > 3) named.push(fill(words.more, 'n', bills.length - 3));
  const day = days === 0 ? '' : `, ${fill(words.on, 'day', dayText(bills[0]!.dueDate, language))}`;
  return {
    title: days === 0 ? words.dueToday : fill(words.dueIn, 'n', days),
    body: bills.length === 1 ? `${named[0]}${day}` : named.join(' · '),
    url: '/bills?tab=due',
    urgent: true,
  };
}

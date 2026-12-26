/**
 * Reads a bill email: is it an invoice or a payment confirmation, and what are its amount,
 * due date and the number that identifies the bill. It only reads; nothing is saved from here, and
 * the person confirms what it found. Money is in hundredths, dates are "YYYY-MM-DD".
 */

import { type BillType, billTypeOf } from './bill-type.js';
import { countryCurrency, NO_PLACE, type ReaderPlace } from './country.js';
import { type DayOrder, dayOrder, numericDay, realDay, type WrittenDay } from './written-day.js';

export type EmailKind = 'invoice' | 'payment' | 'unknown';
export type EmailSender = 'vodovod' | 'telekom' | 'generic';

export interface PaidItem {
  /** The invoice (water) or account (Telekom) number this payment is for. */
  reference: string;
  amountMinor: number | null;
  /** "YYYY-MM" the invoice belongs to, when the email says. */
  period: string | null;
}

export interface ReadEmail {
  kind: EmailKind;
  sender: EmailSender;
  amountMinor: number | null;
  /** "USD", or a bare "$" or "¥" (see `emailCurrency`); null when the email does not say. */
  currency: string | null;
  /** Invoices: the last day to pay. */
  dueDate: string | null;
  /** The two days it could be, when "01/08/2027" is all there is; `dueDate` is then null. */
  dueOptions: string[];
  /** Payments: the day it was paid, when the email says. */
  paidOn: string | null;
  paidOptions: string[];
  /** Invoices: the number that a payment confirmation will repeat. */
  reference: string | null;
  /** The customer or subscriber number: the same on every bill of one supplier. */
  customerRef: string | null;
  /** Payments: every invoice the payment covered. */
  paid: PaidItem[];
  /** Invoice says it includes late interest. */
  hasInterest: boolean;
  billType: BillType | null;
}

export interface EmailInput {
  from: string;
  subject: string;
  /** The readable text of the email (HTML already turned into text). */
  text: string;
}

/** One line, single spaces: the layouts differ but the sentences do not. */
export function squash(text: string): string {
  return text
    .replace(/[\u00a0\u2000-\u200b]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * "999.00", "4.520,00", "1,818.00" and "4520" all mean what they look like: the last separator
 * followed by exactly two digits is the decimal point, any other separator groups thousands.
 */
export function parseMoney(raw: string): number | null {
  const text = raw.replace(/\s/g, '');
  if (!/^\d[\d.,]*$/.test(text)) return null;
  const decimal = /[.,](\d{2})$/.exec(text);
  const whole = (decimal ? text.slice(0, -3) : text).replace(/[.,]/g, '');
  const cents = decimal ? decimal[1]! : '00';
  const value = Number(whole + cents);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** "20.12.2026" or "20/12/2026" to "2026-12-20"; null when it is not a real day. */
export function parseDay(raw: string): string | null {
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
    return null;
  }
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** How each month begins in English, German and French, without accents. */
const MONTHS = [
  /^jan/,
  /^f[ae]?[bv]/,
  /^mar/,
  /^a[pv]r/,
  /^ma[iy]/,
  /^jui?n/,
  /^jui?l/,
  /^a(?:ug|ou)/,
  /^sep/,
  /^o[ck]t/,
  /^nov/,
  /^de[cz]/,
];

const monthNumber = (word: string): number => {
  const plain = word
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return MONTHS.findIndex((month) => month.test(plain)) + 1;
};

const MONTH_WORD =
  '(jan(?:uary?|vier)?|feb(?:ruary?)?|février|mar(?:ch|s)?|märz|apr(?:il)?|avril|ma[iy]|jun[ei]?|juin|jul[iy]?|juillet|aug(?:ust)?|août|sep(?:t(?:emb(?:er|re))?)?|o[ck]t(?:ob(?:er|re))?|nov(?:emb(?:er|re))?|de[cz](?:ember)?|décembre)';

/**
 * A day written in words or numbers: "21 December 2026", "Dec 21st, 2026", "2026-12-21",
 * "21/12/2026". Numeric days are read day first, the way the Macedonian emails write them.
 */
export function parseDayText(raw: string): string | null {
  const text = raw.trim().replace(/(\d)(st|nd|rd|th)\b/gi, '$1');
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return realDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const dayFirst = new RegExp(`^(\\d{1,2})\\.? ${MONTH_WORD}\\.?,? (\\d{4})$`, 'i').exec(text);
  if (dayFirst) return realDay(Number(dayFirst[3]), monthNumber(dayFirst[2]!), Number(dayFirst[1]));
  const monthFirst = new RegExp(`^${MONTH_WORD}\\.? (\\d{1,2}),? (\\d{4})$`, 'i').exec(text);
  if (monthFirst) {
    return realDay(Number(monthFirst[3]), monthNumber(monthFirst[1]!), Number(monthFirst[2]));
  }
  return parseDay(text);
}

/** Any way a day is written, numbers included. Numbers alone may mean two days. */
function writtenDay(raw: string, order: DayOrder): WrittenDay {
  return numericDay(raw, order) ?? { day: parseDayText(raw), options: [] };
}

/** Any of the ways a day is written in a bill, for use inside a larger pattern. */
const DAY_TEXT = `(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[./-]\\d{1,2}[./-](?:\\d{4}|\\d{2})(?!\\d)|\\d{1,2}(?:st|nd|rd|th|\\.)? ${MONTH_WORD}\\.?,? \\d{4}|${MONTH_WORD}\\.? \\d{1,2}(?:st|nd|rd|th)?,? \\d{4})`;

function period(raw: string): string | null {
  const m = /^(\d{1,2})[-/](\d{4})$/.exec(raw);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return null;
  return `${m[2]}-${m[1]!.padStart(2, '0')}`;
}

const EMPTY: ReadEmail = {
  kind: 'unknown',
  sender: 'generic',
  amountMinor: null,
  currency: null,
  dueDate: null,
  dueOptions: [],
  paidOn: null,
  paidOptions: [],
  reference: null,
  customerRef: null,
  paid: [],
  hasInterest: false,
  billType: null,
};

const PAYMENT_WORDS =
  /потврда за (извршена )?(уплата|плаќање)|успешно плаќање|плаќањето е успешно|платено|payment (confirmation|confirmed|received|successful|processed|receipt)|(thank you for|thanks for) your payment|we(?:'ve| have) received your payment|receipt for your payment|\bpaid\b|zahlungsbestätigung|zahlung .{0,40}?(?:erhalten|eingegangen)|haben ihre zahlung|confirmation de paiement|paiement (?:reçu|confirmé|effectué)|reçu votre paiement/i;
const INVOICE_WORDS =
  /достава на сметка|електронска сметка|е-сметка|сметка за месец|фактура|\binvoice\b|\bbill\b|\bstatement\b|amount due|payment due|rechnung|\bfacture\b/i;
/** Wording that only an unpaid bill uses; beats a stray "paid" in the body. */
const DUE_WORDS =
  /amount due|balance due|total due|payment due|due (?:date|on|by)|please pay|pay by|zahlbar bis|fällig (?:am|bis)|net à payer|montant à payer|échéance|à régler avant|рок (?:на|за) плаќање|рок до \d|доспева/i;

function senderOf(from: string): EmailSender {
  const f = from.toLowerCase();
  if (f.includes('vodovod-skopje.com.mk')) return 'vodovod';
  if (f.includes('telekom.mk')) return 'telekom';
  return 'generic';
}

function kindOf(subject: string, body: string): EmailKind {
  // The subject decides first: "Потврда за плаќање" is a payment even though the body says "сметка".
  if (PAYMENT_WORDS.test(subject)) return 'payment';
  if (INVOICE_WORDS.test(subject)) return 'invoice';
  if (DUE_WORDS.test(body) && !/(thank you for|thanks for) your payment/i.test(body))
    return 'invoice';
  if (PAYMENT_WORDS.test(body)) return 'payment';
  if (INVOICE_WORDS.test(body)) return 'invoice';
  return 'unknown';
}

function readVodovod(kind: EmailKind, body: string): Partial<ReadEmail> {
  if (kind === 'invoice') {
    const m =
      /сметка за месец (\d{1,2}-\d{4}) со број (\d+) и рок на плаќање (\d{1,2}\.\d{1,2}\.\d{4}) за број на претплатник (\d+) изнесува ([\d.,]+) денари/i.exec(
        body,
      );
    if (!m) return {};
    return {
      dueDate: parseDay(m[3]!),
      reference: m[2]!,
      customerRef: m[4]!,
      amountMinor: parseMoney(m[5]!),
    };
  }
  if (kind === 'payment') {
    const total = /во износ од:? ([\d.,]+) денари/i.exec(body);
    const paid: PaidItem[] = [];
    for (const row of body.matchAll(/(\d{5,8}) (\d{10,16}) (\d{1,2}-\d{4}) ([\d.,]+)/g)) {
      paid.push({
        reference: row[2]!,
        amountMinor: parseMoney(row[4]!),
        period: period(row[3]!),
      });
    }
    return {
      amountMinor: total ? parseMoney(total[1]!) : null,
      customerRef: /(\d{5,8}) \d{10,16} \d{1,2}-\d{4}/.exec(body)?.[1] ?? null,
      paid,
    };
  }
  return {};
}

function readTelekom(kind: EmailKind, body: string): Partial<ReadEmail> {
  if (kind === 'invoice') {
    const account = /Број на сметка: (\d{8,16})/.exec(body);
    const due = /Рок за плаќање: (\d{1,2}\.\d{1,2}\.\d{4})/.exec(body);
    const amount = /Износ: ([\d.,]+) ден/.exec(body);
    const customer = /Код на претплатник: ([\d.]+)/.exec(body);
    return {
      reference: account?.[1] ?? null,
      dueDate: due ? parseDay(due[1]!) : null,
      amountMinor: amount ? parseMoney(amount[1]!) : null,
      customerRef: customer?.[1] ?? null,
    };
  }
  if (kind === 'payment') {
    const day = /извршено на (\d{1,2}\.\d{1,2}\.\d{4})/.exec(body);
    const total = /Вкупен износ: ([\d.,]+) ден/.exec(body);
    const paid: PaidItem[] = [];
    for (const row of body.matchAll(/(?:^| )\d{1,2} (\d{8,16}) .{0,60}? ([\d.]+,\d{2}) ПЛАТЕНО/g)) {
      paid.push({ reference: row[1]!, amountMinor: parseMoney(row[2]!), period: null });
    }
    return {
      paidOn: day ? parseDay(day[1]!) : null,
      amountMinor: total ? parseMoney(total[1]!) : null,
      paid,
    };
  }
  return {};
}

/** Codes that can stand next to an amount. "TRY" and "ALL" are left out: they are English words. */
const CODES =
  'idr|isk|myr|php|rub|usd|eur|gbp|chf|mkd|jpy|cny|aud|cad|hkd|sgd|nzd|sek|nok|dkk|pln|czk|huf|ron|bgn|rsd|bam|ils|inr|krw|mxn|thb|zar|brl';
const CODE = `(?:${CODES})(?![a-z])`;
const CURRENCY = `(?:(?:us|au|a|ca|c|hk|s|nz|r)\\$|[£$€¥₹₺₱₩₪฿₽]|${CODE}|euros?(?![a-z])|dollars?(?![a-z])|zł|kč|kr\\.?(?![a-z])|tl(?![a-z])|lei(?![a-z])|денари|ден\\.?|евра|евро|долари)`;
const CURRENCY_NAMES: Record<string, string> = {
  us$: 'USD',
  au$: 'AUD',
  a$: 'AUD',
  ca$: 'CAD',
  c$: 'CAD',
  hk$: 'HKD',
  s$: 'SGD',
  nz$: 'NZD',
  r$: 'BRL',
  '£': 'GBP',
  '€': 'EUR',
  '₹': 'INR',
  '₺': 'TRY',
  euro: 'EUR',
  euros: 'EUR',
  евра: 'EUR',
  евро: 'EUR',
  dollar: '$',
  dollars: '$',
  долари: 'USD',
  денари: 'MKD',
  ден: 'MKD',
  'ден.': 'MKD',
  zł: 'PLN',
  kč: 'CZK',
  '₱': 'PHP',
  '₩': 'KRW',
  '₪': 'ILS',
  '฿': 'THB',
  '₽': 'RUB',
  tl: 'TRY',
  lei: 'RON',
  kr: 'kr',
  'kr.': 'kr',
};
const currencyOf = (raw: string): string => {
  const text = raw.toLowerCase();
  return CURRENCY_NAMES[text] ?? text.toUpperCase();
};

const DOLLARS = ['USD', 'AUD', 'CAD', 'HKD', 'SGD', 'NZD'];
/** Signs several countries use: whose money it can be, and which when nothing else says. */
const SHARED_SIGNS: Record<string, { of: string[]; else: string }> = {
  $: { of: DOLLARS, else: 'USD' },
  '¥': { of: ['JPY', 'CNY'], else: 'JPY' },
  kr: { of: ['SEK', 'NOK', 'DKK', 'ISK'], else: 'SEK' },
};
/**
 * The currency of a bill for a person. A sign several countries use is read as the money of the
 * country they live in, then as their own currency, if it is one of those.
 */
export function emailCurrency(
  read: string | null,
  own: string,
  country: string | null = null,
  /** On a trip: the money of the last receipts there. */
  trip: string | null = null,
): string {
  const shared = read ? SHARED_SIGNS[read] : undefined;
  if (!shared) return read ?? own;
  const mine = [trip, countryCurrency(country), own].find((c) => c && shared.of.includes(c));
  return mine ?? shared.else;
}

/** Labels that are clearly about what to pay, so the amount may be written bare. */
const STRONG_AMOUNT_LABELS = [
  // EVN: this bill alone. "Вкупно за плаќање" further down adds the unpaid bills before it.
  `износ за плаќање по фактура(?: со рок до \\d{1,2}\\.\\d{1,2}\\.\\d{4})?`,
  'total amount due',
  'amount due',
  'balance due',
  'total due',
  'amount to pay',
  'total to pay',
  'please pay',
  'вкупно за плаќање',
  'за плаќање',
  'zu zahlender betrag',
  'zahlbetrag',
  'offener betrag',
  'rechnungsbetrag',
  'gesamtbetrag',
  'net à payer',
  'montant à payer',
  'total à payer',
  'montant dû',
  'total ttc',
  'вкупен износ',
  'износ',
];
/** Labels used for many other numbers, so only an amount with a currency next to it counts. */
const WEAK_AMOUNT_LABELS = [
  'total amount',
  'bill total',
  'total',
  'amount',
  'you paid',
  'payment of',
  'bill of',
  'bill for',
  'zahlung (?:über|von)',
  'paiement de',
  'montant',
  'betrag',
];

/** Also "1 234,50": a space may group thousands, but only when the decimals show it is money. */
const AMOUNT = '\\d{1,3}(?: \\d{3})+[.,]\\d{2}|\\d[\\d.,]*\\d|\\d';

/** A day such as "21.12.2026", which must never be read as an amount. */
const LOOKS_LIKE_DAY = /^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/;

interface Money {
  amountMinor: number;
  currency: string | null;
}

/**
 * The first money amount that follows `pattern` in the text, skipping dates and "due date" labels.
 * The pattern names the amount `a` or `b`, and the currency written before and after it `x` and `y`.
 */
function amountAfter(body: string, pattern: string): Money | null {
  for (const m of body.matchAll(new RegExp(pattern, 'gi'))) {
    // "Рок за плаќање" is a due date, not "за плаќање" (to pay).
    if (/рок $/i.test(body.slice(Math.max(0, m.index! - 4), m.index!))) continue;
    const { a, b, x, y, z } = m.groups ?? {};
    const raw = a ?? b;
    if (!raw || LOOKS_LIKE_DAY.test(raw)) continue;
    const amountMinor = parseMoney(raw);
    if (!amountMinor) continue;
    // "$20.00 CAD": the code says more than the sign.
    const signs = [y ?? z, x].filter((c) => c !== undefined).map(currencyOf);
    const currency = signs.find((c) => c.length === 3) ?? signs[0] ?? null;
    return { amountMinor, currency };
  }
  return null;
}

/** "Currency: USD", "all amounts in EUR": said once for the whole bill. */
function statedCurrency(body: string): string | null {
  const m = new RegExp(
    `(?:currency|валута|währung|devise)[: ]+(${CODE})|(?:amounts?|prices) (?:are )?(?:shown )?in (${CODE})`,
    'i',
  ).exec(body);
  return m ? (m[1] ?? m[2])!.toUpperCase() : null;
}

function findAmount(body: string): Money | null {
  const patterns = [
    ...STRONG_AMOUNT_LABELS.map(
      (label) =>
        `${label}[: ]+(?:е |од |of |is )?(?<x>${CURRENCY})? ?(?<a>${AMOUNT})(?: ?(?<y>${CURRENCY}))?`,
    ),
    ...WEAK_AMOUNT_LABELS.map(
      (label) =>
        `${label}[: ]+(?:of |is )?(?:(?<x>${CURRENCY}) ?(?<a>${AMOUNT})(?: ?(?<y>${CODE}))?|(?<b>${AMOUNT}) ?(?<z>${CURRENCY}))`,
    ),
  ];
  for (const pattern of patterns) {
    const found = amountAfter(body, pattern);
    if (!found) continue;
    if (found.currency?.length === 3) return found;
    const stated = statedCurrency(body);
    const fits = found.currency !== '$' || (stated && DOLLARS.includes(stated));
    return stated && fits ? { ...found, currency: stated } : found;
  }
  return null;
}

/** Any other sender: only what the words say, so it is shown as a guess for the person to check. */
function readGeneric(kind: EmailKind, body: string, place: ReaderPlace): Partial<ReadEmail> {
  const due = new RegExp(
    `(?:рок (?:(?:на|за) плаќање(?: до)?|до)|payment due(?: date)?|due(?: date| on| by)?|pay by|pay before|датум на доспевање|доспева на|zahlbar bis(?: zum)?|fällig(?:keitsdatum| am| bis)|fälligkeit|date d['’]échéance|échéance|(?:à payer|à régler) avant le|date limite de paiement)[: ]+(?:on |by )?${DAY_TEXT}`,
    'i',
  ).exec(body);
  const paidOn = new RegExp(
    `(?:paid on|payment date|received on|date paid|processed on|извршено на)[: ]+${DAY_TEXT}`,
    'i',
  ).exec(body);
  // "We received your payment of $84.20 on December 20", "Ihre Zahlung … am …", "paiement … le …".
  const receivedOn =
    paidOn ??
    new RegExp(`(?:payment|zahlung|paiement)\\b.{0,40}? (?:on|am|le|du) ${DAY_TEXT}`, 'i').exec(
      body,
    );
  const number =
    /(?:број на (?:сметка|фактура)|invoice (?:no|number|id)\.?|invoice #|фактура (?:број|бр\.?)|bill number|statement number|rechnungs-?(?:nummer|nr\.?)|(?:numéro|n[°º]) de facture|facture n[°º])[: #]*([A-Za-z0-9][\w/-]{3,})/i.exec(
      body,
    ) ??
    // "фактура за електрична енергија ФЕ-1169740498": the number without the letters, as in the PDF.
    /фактура(?: за [\p{L} ]{3,40}?)? (?:\p{L}{1,4}-)?(\d{6,})/iu.exec(body);
  const customer =
    /(?:account (?:number|no\.?)|customer (?:number|no\.?|id)|subscriber number|код на претплатник|број на корисник|kunden-?(?:nummer|nr\.?)|(?:numéro|n[°º]) (?:de )?client)[: #]*([A-Za-z0-9][\w.-]{3,})/i.exec(
      body,
    );
  const money = findAmount(body);
  const currency = money?.currency
    ? emailCurrency(money.currency, place.currency ?? '', place.country)
    : null;
  const order = dayOrder(body, currency, place);
  const none: WrittenDay = { day: null, options: [] };
  const dueDay = kind === 'invoice' && due ? writtenDay(due[1]!, order) : none;
  const paidDay = kind === 'payment' && receivedOn ? writtenDay(receivedOn[1]!, order) : none;
  return {
    amountMinor: money?.amountMinor ?? null,
    currency: money?.currency ?? null,
    dueDate: dueDay.day,
    dueOptions: dueDay.options,
    paidOn: paidDay.day,
    paidOptions: paidDay.options,
    reference: kind === 'invoice' ? (number?.[1] ?? null) : null,
    customerRef: customer?.[1] ?? null,
  };
}

export function readEmail(input: EmailInput, place: ReaderPlace = NO_PLACE): ReadEmail {
  const body = squash(input.text);
  const sender = senderOf(input.from);
  const kind = kindOf(squash(input.subject), body);
  const found =
    sender === 'vodovod'
      ? readVodovod(kind, body)
      : sender === 'telekom'
        ? readTelekom(kind, body)
        : readGeneric(kind, body, place);
  return {
    ...EMPTY,
    ...(sender !== 'generic' && { currency: 'MKD' }),
    ...found,
    kind,
    sender,
    billType: billTypeOf({ from: input.from, subject: squash(input.subject), text: body }),
    hasInterest:
      kind === 'invoice' &&
      /камата|late (?:payment )?(?:fee|charge)|interest (?:charge|added|applied)|overdue (?:fee|charge)/i.test(
        body,
      ),
  };
}

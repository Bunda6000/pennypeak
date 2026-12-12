import { merchantKey } from './merchant';

/** A bank line: signed amount in hundredths (spending is negative). */
/** The key every transfer to or from a private person shares, so no personal name is kept or sent anywhere. */
export const PERSON_KEY = 'person-transfer';

export interface BankRow {
  date: string;
  description: string;
  amount: number;
  key: string;
}

export interface ColumnMap {
  /** First row of data (the row after the header). */
  firstRow: number;
  date: number;
  description: number;
  /** One signed column, or -1 when debit and credit are separate. */
  amount: number;
  debit: number;
  credit: number;
}

/** A number as people write it: 1.234,56 or 1,234.56 or -500 or (500) or 500-. */
export function parseAmount(raw: string): number | null {
  let text = raw.replace(/[−–]/g, '-').replace(/[^\d.,()\-+]/g, '');
  if (text === '') return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1);
  } else if (text.endsWith('-')) {
    negative = !negative;
    text = text.slice(0, -1);
  }
  text = text.replace(/^\+/, '');
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? ',' : '.';
    const thousands = decimal === ',' ? '.' : ',';
    text = text.split(thousands).join('').replace(decimal, '.');
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? ',' : '.';
    const parts = text.split(sep);
    const tail = parts[parts.length - 1]!;
    const thousands =
      parts.length > 2 || (tail.length === 3 && parts[0]!.length <= 3 && parts[0] !== '0');
    text = thousands ? parts.join('') : parts.slice(0, -1).join('') + '.' + tail;
  }
  const value = Number(text);
  if (!Number.isFinite(value) || text === '' || text === '.') return null;
  return negative ? -value : value;
}

/** A cell that is a number (with an optional sign, thousands marks or a currency), not text with a digit in it. */
const isMoney = (cell: string) =>
  /^[()+\-−–]?\s*\d[\d\s.,']*\)?-?\s*(mkd|ден\.?|eur|€|usd|\$)?$/i.test(cell.trim()) &&
  parseDate(cell) === null &&
  parseAmount(cell) !== null;

const pad = (n: number) => String(n).padStart(2, '0');

/** A day as "YYYY-MM-DD" from d.m.yyyy, d/m/yyyy, d-m-yyyy or yyyy-mm-dd (day first, as in Macedonia). */
export function parseDate(raw: string): string | null {
  const text = raw.trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(text);
  if (match) {
    y = Number(match[1]);
    m = Number(match[2]);
    d = Number(match[3]);
  } else {
    match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?!\d)/.exec(text);
    if (!match) return null;
    d = Number(match[1]);
    m = Number(match[2]);
    y = Number(match[3]);
    if (y < 100) y += 2000;
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d)
    return null;
  if (y < 2000) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

const HEADERS = {
  date: /dat(e|um)|датум|booking|valuta|валута/i,
  description:
    /desc|opis|опис|namena|намена|naziv|назив|detail|payee|merchant|counterpart|partner|primatel|прим|цел|memo|narrat|објаснување/i,
  amount: /^(amount|iznos|износ|suma|сума|vrednost|вредност)/i,
  debit:
    /debit|дебит|isplata|исплата|rashod|расход|должи|должењ|outflow|withdraw|paid out|задолж|zaduz|товар|трошок|teret/i,
  credit:
    /credit|кредит|uplata|уплата|prihod|приход|побарува|inflow|deposit|paid in|одобр|во\s*корист|u\s*korist|в\s*корист/i,
} as const;

/**
 * Two money columns where a line fills one or the other (debit and credit), found by what the
 * cells hold. A running balance fills every line, so it is never taken for one of them.
 * The column filled on more lines is the debit: most lines on a personal account are spending.
 */
function twinColumns(
  rows: string[][],
  map: Pick<ColumnMap, 'firstRow' | 'date' | 'description'>,
  mustInclude = -1,
): { debit: number; credit: number } | null {
  const body = rows.slice(map.firstRow, map.firstRow + 600).filter((r) => {
    return parseDate(r[map.date] ?? '') !== null;
  });
  if (body.length < 4) return null;
  const width = Math.max(0, ...body.map((r) => r.length));
  const filled = new Map<number, Set<number>>();
  for (let i = 0; i < width; i++) {
    if (i === map.date || i === map.description) continue;
    const set = new Set<number>();
    body.forEach((r, k) => {
      const cell = r[i] ?? '';
      if (isMoney(cell) && parseAmount(cell)) set.add(k);
    });
    if (set.size >= 2) filled.set(i, set);
  }
  let best: { debit: number; credit: number; union: number } | null = null;
  const indexes = [...filled.keys()];
  for (const a of indexes) {
    for (const b of indexes) {
      if (b <= a || (mustInclude >= 0 && a !== mustInclude && b !== mustInclude)) continue;
      const sa = filled.get(a)!;
      const sb = filled.get(b)!;
      let both = 0;
      for (const k of sa) if (sb.has(k)) both++;
      const union = sa.size + sb.size - both;
      if (both / union > 0.1 || union < body.length * 0.6) continue;
      if (best && best.union >= union) continue;
      best = sb.size > sa.size ? { debit: b, credit: a, union } : { debit: a, credit: b, union };
    }
  }
  return best && { debit: best.debit, credit: best.credit };
}

/** Finds which column is which, from the header row when there is one, else from what the cells look like. */
export function detectColumns(rows: string[][]): ColumnMap | null {
  const width = Math.max(0, ...rows.slice(0, 20).map((r) => r.length));
  for (let h = 0; h < Math.min(rows.length, 15); h++) {
    const cells = rows[h]!;
    const find = (test: RegExp | ((c: string) => boolean)) =>
      cells.findIndex((c) => (typeof test === 'function' ? test(c) : test.test(c)));
    const date = find(HEADERS.date);
    if (date < 0) continue;
    const debit = find((c) => HEADERS.debit.test(c));
    const credit = find((c) => HEADERS.credit.test(c));
    // "Износ на должење" is a debit column, not the one signed amount.
    const amount = cells.findIndex((c, i) => i !== debit && i !== credit && HEADERS.amount.test(c));
    if (amount < 0 && debit < 0 && credit < 0) continue;
    let description = find(HEADERS.description);
    if (description < 0 || description === date) {
      description = cells.findIndex(
        (_, i) => i !== date && i !== amount && i !== debit && i !== credit,
      );
    }
    if (description < 0) continue;
    const found = { firstRow: h + 1, date, description, amount, debit, credit };
    if (debit < 0 && credit < 0) {
      // One amount column by its header, but a twin beside it: really debit and credit.
      const twin = twinColumns(rows, found, amount);
      if (twin) return { ...found, amount: -1, ...twin };
    }
    return found;
  }
  // No header: guess from content.
  const body = rows.slice(0, 30);
  const score = (test: (c: string) => boolean) =>
    Array.from(
      { length: width },
      (_, i) => body.filter((r) => r[i] !== undefined && test(r[i]!)).length,
    );
  const dates = score((c) => parseDate(c) !== null);
  const numbers = score(isMoney);
  const date = dates.indexOf(Math.max(...dates));
  const amount = numbers.indexOf(Math.max(...numbers));
  if (date < 0 || amount < 0 || dates[date]! < 2 || numbers[amount]! < 2) return null;
  const textLen = Array.from({ length: width }, (_, i) =>
    body.reduce((sum, r) => sum + (i === date || i === amount ? 0 : (r[i] ?? '').length), 0),
  );
  const description = textLen.indexOf(Math.max(...textLen));
  if (description < 0 || textLen[description] === 0) return null;
  const found = { firstRow: 0, date, description, amount, debit: -1, credit: -1 };
  const twin = twinColumns(rows, found);
  return twin ? { ...found, amount: -1, ...twin } : found;
}

/**
 * Some banks print a line under each payment: the other side's account. A private person has a
 * 13-digit national ID number there, a shop or company a short bank code. The line under a dated
 * row is meant, never another dated one.
 */
function isPersonLine(next: string[] | undefined, row: string[], map: ColumnMap): boolean {
  if (!next || parseDate(next[map.date] ?? '') !== null) return false;
  if (row === next) return false;
  return next.some((cell) => /^\d{13}$/.test(cell.trim()));
}

/**
 * The rows of the file as bank lines. `positiveIsSpending` is for files that list all amounts
 * without signs: then positive numbers are spending (the user is asked which way it is).
 */
export function readBankRows(
  rows: string[][],
  map: ColumnMap,
  positiveIsSpending = false,
): BankRow[] {
  const out: BankRow[] = [];
  for (let at = map.firstRow; at < rows.length; at++) {
    const row = rows[at]!;
    const date = parseDate(row[map.date] ?? '');
    if (!date) continue;
    let amount: number | null = null;
    if (map.amount >= 0) {
      amount = parseAmount(row[map.amount] ?? '');
      if (amount !== null && positiveIsSpending) amount = -amount;
    }
    if ((amount === null || amount === 0) && (map.debit >= 0 || map.credit >= 0)) {
      const debit = map.debit >= 0 ? parseAmount(row[map.debit] ?? '') : null;
      const credit = map.credit >= 0 ? parseAmount(row[map.credit] ?? '') : null;
      if (debit) amount = -Math.abs(debit);
      else if (credit) amount = Math.abs(credit);
    }
    if (amount === null || amount === 0) continue;
    const person = isPersonLine(rows[at + 1], row, map);
    const description = person ? '' : (row[map.description] ?? '').replace(/\s+/g, ' ').trim();
    out.push({
      date,
      description,
      amount: Math.round(amount * 100),
      key: person ? PERSON_KEY : merchantKey(description),
    });
  }
  return out;
}

/** True when no amount in the file is negative, so the signs cannot tell spending from income. */
export const hasNoSigns = (rows: BankRow[]) => rows.length > 0 && rows.every((r) => r.amount > 0);

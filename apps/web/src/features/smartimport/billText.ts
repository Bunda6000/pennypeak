import { parseAmount, parseDate } from './bankStatement';
import { merchantKey } from './merchant';

export interface ReadBill {
  merchant: string;
  amount: number | null;
  currency: 'MKD' | 'EUR';
  /** "YYYY-MM-DD" or null when no date was found. */
  date: string | null;
  /**
   * True when the total could not be confirmed: it came from somewhere other than the "total" line,
   * the line was cut off, or the cash or card line says something else. The person should look at
   * it twice, and the AI may be asked.
   */
  amountDoubt?: boolean;
}

const TOTAL =
  /(total|[pnп][pр][oо][mм][eе][tт]|вкупен\s*промет|вкупно|vkupen\s*promet|за\s*плаќање|за\s*плаќ|износ\s*за|amount\s*due|sum|сума|zbir|vkupno|za\s*plakanje|iznos|gesamt|summe|endbetrag|zu\s*zahlen|zahlbetrag|rechnungsbetrag|montant|à\s*payer|a\s*payer|net\s*à\s*payer|somme|ttc)/i;
/** Lines every fiscal receipt starts with, which say nothing about who sold. */
const GENERIC =
  /фискал|сметка|fiskal|smetka|cmetka|receipt|касов|копија|копи[ја]|rechnung|kassenbon|quittung|beleg|kassenzettel|facture|ticket\s*de\s*caisse|reçu|recu\b/i;
const COMPANY =
  /дооел|доо\b|\bад\b|јп\b|трговско|магазин|d\.?o\.?o|ltd|gmbh|\bag\b|\bkg\b|\bug\b|\bsarl\b|\bsas\b|\bsa\b/i;
/** "Д.О.О.Е.Л." as printed with dots, and as OCR often misreads its letters as zeros. */
const LEGAL_FORM =
  /\s+(?:д\.\s?[о0]\.\s?[о0]\.\s?е\.\s?[л0n]\.?(?=\s|$).*|[дd1]\.\s?[о0]\.\s?[о0]\.?\s*$)/iu;
const PAYMENT =
  /картич|готов[оа]|на\s*кредит|kartic|gotov|na\s*kredit|card|cash|\bbar\b|karte|carte|esp[eè]ces|bargeld|bezahlt/i;
/** Street addresses and tax numbers: they sit right under the seller's name but are not the seller. */
const ADDRESS =
  /^\W*(улица|ул\.|булевар|бул\.|street|str\.|ulica|bulevar|dan\.|дан\.|ддв\s*број|даночен|\bid\s*no|vat\s*(no|id))/i;
const NUMBER = /\d[\d.,\s]*\d|\d/g;

/** The amounts on a line, ignoring dates and things like tax percentages. */
function amountsIn(line: string): number[] {
  // Receipt printers slash their zeros, which OCR reads as 8: "2813,88" is "2813,00".
  const fixed = line.replace(/([.,])(88|08|80)(?!\d)/g, '$100');
  const withoutDates = fixed.replace(/\d{1,4}[./-]\d{1,2}[./-]\d{2,4}/g, ' ');
  const found: number[] = [];
  for (const match of withoutDates.matchAll(NUMBER)) {
    const text = match[0].replace(/\s+/g, '');
    if (!/[.,]\d{1,2}$/.test(text) && text.length > 7) continue;
    const value = parseAmount(text);
    if (value !== null && value > 0) found.push(value);
  }
  return found;
}

/**
 * Fiscal receipts print money with a comma and exactly two decimals ("540,00"). OCR often reads the
 * slashed zeros as a third digit ("548,608"), which would otherwise be taken as a thousands separator.
 */
function centsFix(line: string): string {
  return line.replace(/(\d),\s?(\d{2})\d(?![\d.,])/g, '$1,$2');
}

/** True when the line has an amount with exactly two decimals, as a fiscal receipt prints it. */
function hasCents(line: string): boolean {
  return /\d[.,]\d{2}(?!\d)/.test(centsFix(line));
}

/** The amounts on a fiscal-receipt line (total or payment), with the comma-and-two-decimals rule. */
function fiscalAmountsIn(line: string): number[] {
  return amountsIn(centsFix(line));
}

/** VAT rates on North Macedonian receipts: A 18%, Б 5%, В 10%. */
const VAT_RATES = [0.18, 0.05, 0.1];

/**
 * Receipt printers slash their zeros, and OCR reads a slashed zero as 8 ("540" becomes "548"). The
 * printed VAT total is a check: for a one-rate receipt it is the total times rate / (1 + rate). When
 * the amount as read does not fit any VAT figure on the receipt but exactly one version with some
 * 8s turned back into 0s does, that version is the total.
 */
/** Every amount with cents on the receipt: the printed VAT figures are among them. */
function vatFigures(lines: string[]): number[] {
  const figures: number[] = [];
  for (const line of lines) {
    for (const m of line.matchAll(/\d{1,6}[.,]\d{2}(?!\d)/g)) {
      const v = parseAmount(m[0]);
      if (v !== null && v > 0) figures.push(v);
    }
  }
  return figures;
}

/** True when a printed figure is the VAT of `total` at one of the rates. */
function vatFits(total: number, figures: number[]): boolean {
  return VAT_RATES.some((r) => {
    const expected = (total * r) / (1 + r);
    return figures.some((v) => Math.abs(v - expected) <= 0.011);
  });
}

function fixZerosByVat(amount: number, lines: string[]): number {
  const vats = vatFigures(lines);
  const fits = (total: number) => vatFits(total, vats);
  if (fits(amount)) return amount;
  const whole = Math.trunc(amount);
  const cents = Math.round((amount - whole) * 100);
  const digits = String(whole).split('');
  const eights = digits.flatMap((d, i) => (d === '8' ? [i] : []));
  if (eights.length === 0 || eights.length > 4) return amount;
  const found = new Set<number>();
  for (let mask = 1; mask < 1 << eights.length; mask++) {
    const next = [...digits];
    eights.forEach((at, bit) => {
      if (mask & (1 << bit)) next[at] = '0';
    });
    if (next[0] === '0') continue;
    const value = Number(next.join(''));
    if (fits(value)) found.add(value);
    else if (cents > 0 && fits(value + cents / 100)) found.add(value + cents / 100);
  }
  return found.size === 1 ? [...found][0]! : amount;
}

/** Letters OCR often reads in place of digits. */
const LOOKALIKE: Record<string, string> = {
  O: '0',
  o: '0',
  D: '0',
  l: '1',
  I: '1',
  i: '1',
  '|': '1',
  S: '5',
  B: '8',
};

/**
 * The date on a bill. OCR often reads a digit as a similar letter ("1l.12.2O26"), puts spaces
 * round the separators ("11 . 12 . 2026") or runs the time on ("11.12.202614:32"), so each of
 * these is cleaned up before the date is read. Day first, as on North Macedonian receipts.
 */
export function findDate(lines: string[]): string | null {
  for (const line of lines) {
    const tidy = line
      .replace(/\s*([./-])\s*/g, '$1')
      .replace(/[OoDlIi|SB\d]+(?:[./-][OoDlIi|SB\d]+){2}/g, (m) =>
        m.replace(/[OoDlIi|SB]/g, (c) => LOOKALIKE[c] ?? c),
      );
    for (const match of tidy.matchAll(/\d{1,4}[./-]\d{1,2}[./-]\d{2,6}/g)) {
      // A slashed zero read as 8 turns the year 2026 into 2826; a time run on adds digits.
      let text = match[0].replace(/[./-]2[1-9](\d\d)$/, (m, yy) => `${m[0]}20${yy}`);
      text = text.replace(/^(\d{1,2}[./-]\d{1,2}[./-]\d{4})\d{1,2}$/, '$1');
      const parsed = parseDate(text);
      if (parsed) return parsed;
    }
  }
  return null;
}

/**
 * Pulls the merchant, total, date and currency out of the text OCR read from a bill. It is a best
 * guess: the person always confirms or fixes it before anything is saved.
 */
export function readBillText(text: string): ReadBill {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const currency: 'MKD' | 'EUR' =
    /€|\beur\b/i.test(text) && !/ден|mkd|\bden\b/i.test(text) ? 'EUR' : 'MKD';

  let amount: number | null = null;
  // Whether the line the total came from has proper cents ("540,00"); a cut-off one ("28,8") is a guess.
  let totalHasCents = true;
  // Whether the total was read from a "total" line, as opposed to a card line or a guess.
  let fromTotalLine = false;
  // Macedonian fiscal receipts print the grand total as "ВКУПЕН ПРОМЕТ". It beats every other line,
  // including a "ВКУПНО ДДВ" tax line whose word for tax OCR garbled so that it looks like a total.
  // "ПРОМЕТ ОД МАКЕДОНСКИ ПР." is the turnover of Macedonian products, not the total.
  for (const line of lines) {
    if (!/(в[кеи][уи]п[еи]н|vkupen)\s*[пn][pр][oо][mмнh][eе][tт]/i.test(line)) continue;
    if (/ддв|македон|make[dд]|%/i.test(line)) continue;
    const found = fiscalAmountsIn(line);
    if (found.length) {
      amount = Math.max(...found);
      totalHasCents = hasCents(line);
      fromTotalLine = true;
    }
  }
  for (let i = lines.length - 1; i >= 0 && amount === null; i--) {
    const line = lines[i]!;
    // A percent sign means a tax-rate line, even when OCR garbled the word "ддв" on it.
    if (
      !TOTAL.test(line) ||
      /ддв|dds|vat|tax|mwst|ust\b|tva|taxe|steuer|македон|make[dд]|%/i.test(line)
    )
      continue;
    const here = amountsIn(line);
    const next = i + 1 < lines.length ? amountsIn(lines[i + 1]!) : [];
    const candidates = here.length ? here : next;
    if (candidates.length) {
      amount = Math.max(...candidates);
      totalHasCents = hasCents(here.length ? line : lines[i + 1]!);
      fromTotalLine = true;
    }
  }
  // Paying by card charges exactly the total, and that line is short and clean even when the lines
  // above it are not. A card amount bigger than what was found means the total line was misread.
  const card =
    /^\W*(со\s+|на\s+|by\s+|paid\s+by\s+|mit\s+|par\s+)?(картич|кредит|kartic|kredit|card|ec-?karte|kartenzahlung|karte|carte)/i;
  for (const line of lines) {
    if (!card.test(line)) continue;
    // A real card amount always has cents ("719,00"); a long run of digits without them is a misread.
    if (!hasCents(line)) continue;
    const paid = Math.max(0, ...fiscalAmountsIn(line));
    if (paid > (amount ?? 0)) {
      amount = paid;
      fromTotalLine = false;
    }
  }
  // The same total is printed again on the payment line (card or cash). When the two disagree only in
  // the cents, one of them was misread; whole denars are what shops almost always charge.
  if (amount !== null) {
    for (const line of lines) {
      if (!PAYMENT.test(line)) continue;
      for (const other of fiscalAmountsIn(line)) {
        if (Math.trunc(other) === Math.trunc(amount) && other !== amount && other % 1 === 0) {
          amount = other;
        }
      }
    }
  }
  if (amount === null) {
    // The total line was unreadable, but how it was paid (cash, card) repeats the total.
    for (const line of lines) {
      if (!PAYMENT.test(line)) continue;
      const found = fiscalAmountsIn(line);
      if (found.length) amount = Math.max(...found);
    }
  }
  if (amount === null) {
    // No "total" line was read. The total is printed several times (sum, tax base, payment), so the
    // amount that shows up most often, with cents, is the best guess; the biggest breaks ties.
    const counts = new Map<number, number>();
    for (const line of lines) {
      if (/ддв|dds|vat|tax|mwst|tva|steuer/i.test(line)) continue;
      for (const m of line
        .replace(/([.,])(88|08|80)(?!\d)/g, '$100')
        .matchAll(/\d[\d\s]*[.,]\d{2}(?!\d)/g)) {
        const v = parseAmount(m[0].replace(/\s+/g, ''));
        if (v !== null && v > 0) counts.set(v, (counts.get(v) ?? 0) + 1);
      }
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    if (ranked.length) amount = ranked[0]![0];
  }

  if (amount !== null && !totalHasCents) {
    // The total line was cut off ("28,8"); the cash or card line repeats it with its cents.
    const paid = lines
      .filter((l) => PAYMENT.test(l) && hasCents(l))
      .flatMap((l) => fiscalAmountsIn(l));
    if (paid.length) amount = Math.max(...paid);
  }
  if (amount !== null) amount = fixZerosByVat(amount, lines);

  // Is the total confirmed? A printed VAT figure that fits it is proof. Without one, a total read from
  // its own line with cents, that the cash or card line does not contradict, is good enough.
  let amountDoubt = false;
  if (amount !== null && !vatFits(amount, vatFigures(lines))) {
    const total = amount;
    const paid = lines
      .filter((l) => PAYMENT.test(l) && hasCents(l))
      .flatMap((l) => fiscalAmountsIn(l));
    const contradicted = paid.length > 0 && !paid.some((p) => Math.trunc(p) === Math.trunc(total));
    amountDoubt = !fromTotalLine || !totalHasCents || contradicted;
  }

  const date = findDate(lines);

  /** OCR noise reads like "aE NY ov I oF": mostly one or two letter scraps, or capitals inside words. */
  const readable = (l: string) => {
    const words = l.match(/\p{L}+/gu) ?? [];
    if (!words.length) return false;
    const real = words.filter((w) => w.length >= 3).length;
    // Two or more lower-to-upper jumps inside one word ("gHucKA") is never a name.
    const mixed = (w: string) => (w.match(/\p{Ll}(?=\p{Lu})/gu)?.length ?? 0) >= 2;
    if (words.some(mixed)) return false;
    const jumbled = words.filter((w) => /\p{Ll}\p{Lu}/u.test(w)).length;
    return real / words.length >= 0.5 && jumbled <= 1;
  };
  const usable = (raw: string) => {
    const l = raw.replace(LEGAL_FORM, '');
    const letters = l.match(/\p{L}/gu)?.length ?? 0;
    return (
      readable(l) &&
      letters >= 3 &&
      letters / l.replace(/\s/g, '').length > 0.6 &&
      !/^\d/.test(l) &&
      !GENERIC.test(l) &&
      !ADDRESS.test(l) &&
      merchantKey(l) !== ''
    );
  };
  const top = lines.slice(0, 8);
  // A company line (ДООЕЛ, ДОО, АД, d.o.o.) names the seller better than a bare first line does.
  const isCompany = (l: string) => COMPANY.test(l) || LEGAL_FORM.test(l);
  const merchantLine = top.find((l) => usable(l) && isCompany(l)) ?? top.find(usable) ?? '';
  const merchant = merchantLine.replace(/\s+/g, ' ').replace(LEGAL_FORM, '').trim().slice(0, 60);

  return { merchant, amount, currency, date, amountDoubt };
}

import { findDate } from './receiptDay';

/**
 * What the scan screen remembers on this phone about receipts it has seen: which receipts were
 * already saved (so the same one is not saved twice) and which shop belongs to which tax number
 * (so a shop whose name the reader garbles is still recognised). Nothing here leaves the phone.
 */

const RECEIPTS_KEY = 'pp.receipts.v1';
const VENDORS_KEY = 'pp.vendors.v1';
const MAX_RECEIPTS = 300;
const MAX_VENDORS = 200;

/** The fiscal numbers printed under the stamp ("AC455111934"), as OCR read them. */
export function fiscalIds(text: string): string[] {
  const found = new Set<string>();
  // OCR reads the Latin C of "AC" as the Cyrillic С, and sometimes breaks the number with a space.
  for (const m of text.matchAll(/(?<![\p{L}\d])[AА][CС]\s?(\d{9})(?!\d)/gu)) found.add(`AC${m[1]}`);
  return [...found];
}

/**
 * A key for one receipt: its fiscal number, its date and the minute it was printed. A register can
 * issue many receipts a day, so the number alone is not enough; without all three nothing is said.
 */
export function receiptKey(text: string): string | null {
  const id = fiscalIds(text)[0];
  const lines = text.split(/\r?\n/);
  const date = findDate(lines);
  if (!id || !date) return null;
  for (const line of lines) {
    if (!/датум|datum|date/i.test(line)) continue;
    const time = /(?:^|\D)([01]\d|2[0-3])[:.]([0-5]\d)(?:[:.]\s?\d\d?)?(?!\d)/.exec(
      line.replace(/\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/, ' '),
    );
    if (time) return `${id}|${date}|${time[1]}:${time[2]}`;
  }
  return null;
}

/** The shop's tax number as printed ("ДАН.БРОЈ", or the VAT number "МК…"): 13 digits. */
export function taxNumbers(text: string): string[] {
  const found = new Set<string>();
  const labelled =
    /(?:д[аи]?н\.?\s*бро[јjJ]|д[дди]в\s*бро[јjJ]|даночен|edb|vat\s*(?:no|id)?)\W{0,4}(?:M[KК]|МК)?\s?(\d{13})(?!\d)/gi;
  for (const m of text.matchAll(labelled)) found.add(m[1]!);
  for (const m of text.matchAll(/\b[MМ][KК]\s?(\d{13})(?!\d)/g)) found.add(m[1]!);
  return [...found];
}

/** Tax numbers that differ in at most two digits: the same shop, read with a smudge or two. */
function sameShop(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++different > 2) return false;
  return true;
}

function load<T>(key: string): T[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function store(key: string, items: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Without storage nothing is remembered, and nothing breaks.
  }
}

export function seenReceipt(key: string): boolean {
  return load<string>(RECEIPTS_KEY).includes(key);
}

export function rememberReceipt(key: string): void {
  const items = load<string>(RECEIPTS_KEY).filter((k) => k !== key);
  items.push(key);
  store(RECEIPTS_KEY, items.slice(-MAX_RECEIPTS));
}

interface Vendor {
  tax: string;
  name: string;
}

/** The name the person confirmed for the shop with one of these tax numbers, if there is one. */
export function knownShop(taxIds: string[]): string | null {
  const vendors = load<Vendor>(VENDORS_KEY);
  for (const id of taxIds) {
    const hit = vendors.find((v) => typeof v.tax === 'string' && sameShop(v.tax, id));
    if (hit && typeof hit.name === 'string' && hit.name.trim() !== '') return hit.name;
  }
  return null;
}

/** Remembers the name the person confirmed for the shop behind this tax number. */
export function rememberShop(taxIds: string[], name: string): void {
  const tax = taxIds[0];
  const clean = name.trim();
  if (!tax || clean === '') return;
  const vendors = load<Vendor>(VENDORS_KEY).filter((v) => !sameShop(v.tax, tax));
  vendors.push({ tax, name: clean });
  store(VENDORS_KEY, vendors.slice(-MAX_VENDORS));
}

import type { DetectLayoutData, LayoutGuess } from '@pennypeak/shared';
import { type ColumnMap, parseAmount, parseDate } from './bankStatement';

const MAX_COLUMNS = 60;
const SAMPLE_ROWS = 300;
const STORE_KEY = 'pp.layouts.v1';

/** "A", "B", ... "AA": how a spreadsheet names column number `index`. */
export function columnLetter(index: number): string {
  let n = index;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

const isNumberLike = (cell: string) => /^[()+\-−–]?\s*\d[\d\s.,']*\)?$/.test(cell.trim());

/** The first row that holds a date in any column: the headings are above it. */
export function firstDataRow(rows: string[][]): number {
  const at = rows.findIndex((r) => r.some((c) => parseDate(c) !== null));
  return at < 0 ? 0 : at;
}

/** The text above the data in one column, never a date or a number: its heading. */
function headingOf(rows: string[][], column: number, until: number): string {
  const words: string[] = [];
  for (const row of rows.slice(0, until)) {
    const cell = (row[column] ?? '').replace(/\s+/g, ' ').trim();
    if (cell && cell.length <= 40 && !isNumberLike(cell) && parseDate(cell) === null)
      words.push(cell);
  }
  return words.join(' ').slice(0, 60);
}

/**
 * What the AI may see of an unknown file: for each filled column its heading and what share of its
 * cells look like dates, money or text. Never a cell from the data itself.
 */
export function describeColumns(rows: string[][]): DetectLayoutData['columns'] {
  const start = firstDataRow(rows);
  const body = rows.slice(start, start + SAMPLE_ROWS);
  const width = Math.min(MAX_COLUMNS * 4, Math.max(0, ...rows.slice(0, 50).map((r) => r.length)));
  const columns: DetectLayoutData['columns'] = [];
  for (let i = 0; i < width && columns.length < MAX_COLUMNS; i++) {
    const cells = body.map((r) => (r[i] ?? '').trim()).filter(Boolean);
    if (cells.length < 2) continue;
    const share = (test: (c: string) => boolean) =>
      Math.round((cells.filter(test).length / cells.length) * 100) / 100;
    columns.push({
      index: i,
      heading: headingOf(rows, i, start),
      dates: share((c) => parseDate(c) !== null),
      money: share((c) => parseDate(c) === null && isNumberLike(c) && parseAmount(c) !== null),
      text: share((c) => !isNumberLike(c) && parseDate(c) === null),
    });
  }
  return columns;
}

/** A map from the AI's answer, or from nothing: the person then fills in what is missing. */
export function mapFrom(rows: string[][], guess: Partial<LayoutGuess> = {}): ColumnMap {
  const date = guess.date ?? -1;
  const dated =
    date >= 0 ? rows.findIndex((r) => parseDate(r[date] ?? '') !== null) : firstDataRow(rows);
  return {
    firstRow: Math.max(0, dated),
    date,
    description: guess.description ?? -1,
    amount: guess.amount ?? -1,
    debit: guess.debit ?? -1,
    credit: guess.credit ?? -1,
  };
}

/** Same headings in the same places: the same bank export, so a confirmed layout can be reused. */
export function layoutSignature(rows: string[][], firstRow: number): string {
  const head = rows
    .slice(0, firstRow)
    .map((r) => r.map((c) => c.trim()))
    .filter((r) => r.some(Boolean))
    .map((r) => r.map((c, i) => (c && !isNumberLike(c) && c.length <= 40 ? `${i}:${c}` : '')))
    .map((r) => r.filter(Boolean).join('|'))
    .filter(Boolean)
    .slice(-4);
  return head.join('/');
}

type Saved = Record<string, Omit<ColumnMap, 'firstRow'>>;

function readSaved(): Saved {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Saved;
  } catch {
    return {};
  }
}

/** The layout the person confirmed before for a file that looks like this one, if any. */
export function rememberedLayout(rows: string[][], firstRow: number): ColumnMap | null {
  const saved = readSaved()[layoutSignature(rows, firstRow)];
  return saved ? { ...saved, firstRow } : null;
}

export function rememberLayout(rows: string[][], map: ColumnMap) {
  const signature = layoutSignature(rows, map.firstRow);
  if (!signature) return;
  const { firstRow: _ignored, ...columns } = map;
  void _ignored;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...readSaved(), [signature]: columns }));
  } catch {
    // The layout is then asked again next time.
  }
}

/**
 * Turns the loose pieces of text in a PDF into readable lines. A PDF stores where each piece is
 * drawn, not what belongs together, and a bill often prints a label above its value:
 *
 *   Invoice number   Due date     Amount due
 *   2026-77          28.12.2026   3,285.00
 *
 * Such a pair of rows is written as "Invoice number: 2026-77", "Due date: 28.12.2026" and so on,
 * because read from left to right the amount due would seem to be "2026".
 */

/** One piece of text as pdf.js gives it. */
export interface PdfTextItem {
  str?: string;
  /** [a, b, c, d, x, y]: size, slant and place. */
  transform?: number[];
  width?: number;
  height?: number;
}

interface Piece {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
}

interface Cell {
  text: string;
  left: number;
  right: number;
}

interface Line {
  y: number;
  size: number;
  cells: Cell[];
}

/** Gaps, in letter heights: a word space, and the empty space between two columns. */
const WORD_GAP = 0.15;
const COLUMN_GAP = 1.2;
/** How far below a label its value may be, in letter heights. */
const VALUE_BELOW = 3;

const hasDigit = (text: string) => /\d/.test(text);
const hasLetter = (text: string) => /\p{L}/u.test(text);

function toPieces(items: PdfTextItem[]): Piece[] {
  const pieces: Piece[] = [];
  for (const { str, transform, width = 0, height = 0 } of items) {
    if (!str?.trim() || !transform || transform.length < 6) continue;
    const [a, b, , d, x, y] = transform as [number, number, number, number, number, number];
    // Text that runs up the side of the page is small print, not part of any line.
    if (Math.abs(b) > Math.abs(a)) continue;
    pieces.push({ text: str, x, y, width, size: height || Math.abs(d) || 10 });
  }
  return pieces;
}

function toLines(pieces: Piece[]): Line[] {
  const rows: { y: number; size: number; pieces: Piece[] }[] = [];
  for (const piece of [...pieces].sort((p, q) => q.y - p.y)) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - piece.y) <= Math.min(row.size, piece.size) * 0.5) {
      row.pieces.push(piece);
      row.size = Math.max(row.size, piece.size);
    } else {
      rows.push({ y: piece.y, size: piece.size, pieces: [piece] });
    }
  }
  return rows.map(({ y, size, pieces: inRow }) => {
    const cells: Cell[] = [];
    for (const p of inRow.sort((q, r) => q.x - r.x)) {
      const cell = cells[cells.length - 1];
      const gap = cell ? p.x - cell.right : Infinity;
      if (!cell || gap > size * COLUMN_GAP) {
        cells.push({ text: p.text, left: p.x, right: p.x + p.width });
      } else {
        cell.text += (gap > size * WORD_GAP ? ' ' : '') + p.text;
        cell.right = Math.max(cell.right, p.x + p.width);
      }
    }
    return {
      y,
      size,
      cells: cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })),
    };
  });
}

/** Labels of `head` with the value printed under each, or null when the rows are not such a pair. */
function pairUp(head: Line, values: Line): string[] | null {
  if (head.y - values.y > Math.max(head.size, values.size) * VALUE_BELOW) return null;
  // Every label must be only a label: a row with numbers in it already reads from left to right.
  if (head.cells.some((c) => hasDigit(c.text) || !hasLetter(c.text))) return null;
  // A row with labels of its own ("Invoice number:  77") does not belong to the line above it.
  if (values.cells.some((c) => c.text.endsWith(':'))) return null;
  // "Address      Amount due" above "Skopje 1000": a single value says too little about its column.
  if (values.cells.length < head.cells.length) return null;
  // One line above another is usually a name above an address, so there the value must look like one:
  // a number, a date, an amount or a code.
  if (head.cells.length === 1 && !values.cells.some((c) => /^\P{L}|^\S+$/u.test(c.text)))
    return null;
  const taken = new Set<Cell>();
  const lines: string[] = [];
  let numbers = 0;
  for (const label of head.cells) {
    const value = values.cells.find(
      (c) => !taken.has(c) && c.left < label.right && c.right > label.left,
    );
    if (!value) return null;
    taken.add(value);
    if (hasDigit(value.text)) numbers += 1;
    lines.push(`${label.text.replace(/:$/, '')}: ${value.text}`);
  }
  // A name may stand among the values, but most of what a bill lists this way are numbers and dates.
  if (numbers * 2 < head.cells.length) return null;
  for (const cell of values.cells) if (!taken.has(cell)) lines.push(cell.text);
  return lines;
}

/** The lines of one page, top to bottom. */
export function pdfPageLines(items: PdfTextItem[]): string[] {
  const lines = toLines(toPieces(items));
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const next = lines[i + 1];
    const pairs = next ? pairUp(line, next) : null;
    if (pairs) {
      out.push(...pairs);
      i += 1;
    } else {
      out.push(line.cells.map((c) => c.text).join(' '));
    }
  }
  return out;
}

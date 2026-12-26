import { type DayOrder, numericDay, type WrittenDay } from '@pennypeak/shared';
import { parseDate } from './bankStatement';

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
 * these is cleaned up before the date is read. `order` says whether "01/08/2026" starts with the day
 * or the month; without one, both days are given.
 */
export function findDay(lines: string[], order: DayOrder): WrittenDay {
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
      const written = numericDay(text, order);
      if (written && (written.day || written.options.length > 0)) return written;
      const day = parseDate(text);
      if (day) return { day, options: [] };
    }
  }
  return { day: null, options: [] };
}

/** The day on a receipt, day first. */
export const findDate = (lines: string[]): string | null => findDay(lines, 'day-first').day;

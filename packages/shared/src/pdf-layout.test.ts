import { describe, expect, it } from 'vitest';
import { pdfPageLines, type PdfTextItem } from './pdf-layout.js';

const at = (str: string, x: number, y: number, size = 10): PdfTextItem => ({
  str,
  transform: [size, 0, 0, size, x, y],
  width: str.length * size * 0.5,
  height: size,
});

describe('pdfPageLines', () => {
  it('puts pieces in reading order, whatever order the file has them in', () => {
    expect(pdfPageLines([at('second', 20, 80), at('one', 60, 100.5), at('line', 20, 100)])).toEqual(
      ['line one', 'second'],
    );
  });

  it('joins a word that is drawn in parts', () => {
    expect(pdfPageLines([at('Amo', 20, 100), at('unt', 35, 100)])).toEqual(['Amount']);
  });

  it('gives each label the value printed below it', () => {
    const page = [
      at('Invoice number', 20, 100),
      at('Due date', 150, 100),
      at('Amount due', 260, 100),
      at('2026-77', 20, 86),
      at('28.12.2026', 150, 86),
      at('3,285.00', 260, 86),
    ];
    expect(pdfPageLines(page)).toEqual([
      'Invoice number: 2026-77',
      'Due date: 28.12.2026',
      'Amount due: 3,285.00',
    ]);
  });

  it('leaves rows alone that read from left to right, or are too far apart', () => {
    expect(
      pdfPageLines([at('Total', 20, 100), at('5.00', 200, 100), at('VAT 18', 20, 86)]),
    ).toEqual(['Total 5.00', 'VAT 18']);
    expect(pdfPageLines([at('Amount due', 20, 100), at('99', 20, 40)])).toEqual([
      'Amount due',
      '99',
    ]);
  });

  it('does not take a company name for the label of the row below it', () => {
    const name = at('Sample Water', 20, 100);
    expect(pdfPageLines([name, at('Main Street 1', 20, 86)])).toEqual([
      'Sample Water',
      'Main Street 1',
    ]);
    for (const label of ['Invoice number:', 'Invoice number']) {
      expect(pdfPageLines([name, at(label, 20, 86), at('W-77', 200, 86)])).toEqual([
        'Sample Water',
        `${label} W-77`,
      ]);
    }
  });

  it('skips text that runs up the side, and empty pieces', () => {
    const side = { str: 'side', transform: [0, 10, -10, 0, 5, 50], width: 20, height: 10 };
    expect(pdfPageLines([side, at(' ', 20, 100), { str: 'x' }, at('Bill', 20, 90)])).toEqual([
      'Bill',
    ]);
  });
});

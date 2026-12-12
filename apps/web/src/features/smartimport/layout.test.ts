import { describe, expect, it } from 'vitest';
import { detectColumns, PERSON_KEY, readBankRows } from './bankStatement';
import { columnLetter, describeColumns, mapFrom } from './layout';

// A trimmed NLB-style export: headings spread over two rows, the other side's account on a
// second line under each payment, and the balance not filled in.
const nlb: string[][] = [
  ['', '', 'ред. бр.', 'Датум', 'Назив на примачот', '', 'Цел', 'Износ', '', '', 'Провизија'],
  ['', '', '', '', 'Број на сметката', '', '', 'Задолжување', '', 'Побарување', ''],
  ['', '', '1', '31.12.2023', 'ИМЕ ПРЕЗИМЕ', '', 'Isplata', '120,00', '', '', '0,00'],
  ['', '', '', '', '1234567890123', '', '', '', '', '', ''],
  ['', '', '2', '31.12.2023', 'SKOPJE APTEKA ZDRAVJE', '', 'APTEKA', '310,00', '', '', '0,00'],
  ['', '', '', '', '210', '', '', '', '', '', ''],
  ['', '', '3', '30.12.2023', 'SKOPJE MARKET ZORA', '', 'MARKET', '1.950,00', '', '', '0,00'],
  ['', '', '', '', '210', '', '', '', '', '', ''],
  ['', '', '4', '29.12.2023', 'PLATA FIRMA', '', 'Plata', '', '', '50.000,00', '0,00'],
];

describe('transfers to a person', () => {
  it('shares one neutral key and keeps no name, while shops keep theirs', () => {
    const map = detectColumns(nlb);
    expect(map).not.toBeNull();
    const rows = readBankRows(nlb, map!);
    const person = rows.find((r) => r.key === PERSON_KEY);
    expect(person?.description).toBe('');
    expect(JSON.stringify(rows)).not.toContain('1234567890123');
    expect(JSON.stringify(rows)).not.toContain('ИМЕ ПРЕЗИМЕ');
    expect(rows.filter((r) => r.description.includes('APTEKA'))).toHaveLength(1);
    expect(rows.find((r) => r.description.includes('PLATA'))?.key).not.toBe(PERSON_KEY);
  });
});

describe('describing an unknown file for the AI', () => {
  it('sends headings and shares, never a cell from the data', () => {
    const columns = describeColumns(nlb);
    const text = JSON.stringify(columns);
    expect(text).not.toContain('APTEKA');
    expect(text).not.toContain('1234567890123');
    expect(text).not.toContain('120,00');
    expect(columns.find((c) => c.index === 3)).toMatchObject({ dates: 1, money: 0 });
    expect(columns.find((c) => c.index === 7)?.money).toBe(1);
    expect(columns.find((c) => c.index === 3)?.heading).toContain('Датум');
  });

  it('builds a map from an answer, finding the first data row itself', () => {
    const map = mapFrom(nlb, { date: 3, description: 4, debit: 7, credit: 9 });
    expect(map.firstRow).toBe(2);
    expect(readBankRows(nlb, map)).toHaveLength(4);
  });
});

describe('column letters', () => {
  it('counts like a spreadsheet', () => {
    expect([0, 2, 25, 26, 27].map(columnLetter)).toEqual(['A', 'C', 'Z', 'AA', 'AB']);
  });
});

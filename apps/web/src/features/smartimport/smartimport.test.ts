import { describe, expect, it } from 'vitest';
import { detectColumns, hasNoSigns, parseAmount, parseDate, readBankRows } from './bankStatement';
import { readBillText } from './billText';
import { unsureOf } from './billAi';
import { parseCsv } from './csv';
import { looksLikeCashWithdrawal, merchantKey } from './merchant';

describe('merchantKey', () => {
  it('turns different bank lines of one shop into the same key', () => {
    expect(merchantKey('POS 4412 TINEX MARKET 12 SKOPJE')).toBe('tinex market');
    expect(merchantKey('Tinex Market 7')).toBe('tinex market');
  });
  it('works for Cyrillic', () => {
    expect(merchantKey('Плаќање Рамстор 123')).toBe('рамстор');
  });
  it('is empty when nothing is left', () => {
    expect(merchantKey('123 456')).toBe('');
  });
  it('recognises cash withdrawals', () => {
    expect(looksLikeCashWithdrawal('ATM NLB SKOPJE')).toBe(true);
    expect(looksLikeCashWithdrawal('NOVO LISICE NLBTU V. SMILEVSKI 55')).toBe(true);
    expect(looksLikeCashWithdrawal('Банкомат Комерцијална')).toBe(true);
    expect(looksLikeCashWithdrawal('Tinex')).toBe(false);
  });
});

describe('parseAmount', () => {
  it.each([
    ['1.234,56', 1234.56],
    ['1,234.56', 1234.56],
    ['-500', -500],
    ['(500,00)', -500],
    ['500-', -500],
    ['2.500', 2500],
    ['12,5', 12.5],
    ['1 250,00 МКД', 1250],
    ['€ 7.32', 7.32],
  ])('%s', (text, value) => expect(parseAmount(text)).toBe(value));
  it('is null for text', () => expect(parseAmount('abc')).toBeNull());
});

describe('parseDate', () => {
  it.each([
    ['05.11.2026', '2026-11-05'],
    ['5/11/26', '2026-11-05'],
    ['2026-11-05 14:33', '2026-11-05'],
    ['05-11-2026', '2026-11-05'],
  ])('%s', (text, day) => expect(parseDate(text)).toBe(day));
  it('refuses impossible days', () => expect(parseDate('31.02.2026')).toBeNull());
});

describe('parseCsv', () => {
  it('finds a semicolon and handles quotes', () => {
    expect(parseCsv('a;b\n"x;y";2\n')).toEqual([
      ['a', 'b'],
      ['x;y', '2'],
    ]);
  });
  it('handles commas and a byte order mark', () => {
    expect(parseCsv('﻿a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('bank statements', () => {
  const withHeader = parseCsv(
    'Датум;Опис;Дебит;Кредит\n05.11.2026;POS TINEX MARKET 12;1.200,00;\n06.11.2026;Плата Acme;;60.000,00\n',
  );

  it('finds columns by their header, debit and credit separate', () => {
    expect(detectColumns(withHeader)).toMatchObject({
      firstRow: 1,
      date: 0,
      description: 1,
      debit: 2,
      credit: 3,
    });
  });

  it('turns debit into spending and credit into income', () => {
    const rows = readBankRows(withHeader, detectColumns(withHeader)!);
    expect(rows.map((r) => [r.date, r.amount, r.key])).toEqual([
      ['2026-11-05', -120000, 'tinex market'],
      ['2026-11-06', 6000000, 'плата acme'],
    ]);
  });

  it('reads one signed amount column', () => {
    const rows = parseCsv('Date,Description,Amount\n2026-11-05,Coffee,-3.50\n2026-11-06,Refund,10');
    const read = readBankRows(rows, detectColumns(rows)!);
    expect(read.map((r) => r.amount)).toEqual([-350, 1000]);
  });

  it('guesses columns when there is no header', () => {
    const rows = parseCsv(
      '05.11.2026;Tinex market;-1200\n06.11.2026;Plata;60000\n07.11.2026;Cafe;-150',
    );
    expect(detectColumns(rows)).toMatchObject({ firstRow: 0, date: 0, amount: 2, description: 1 });
  });

  describe('debit and credit as two unsigned columns', () => {
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => {
        const day = String(i + 1).padStart(2, '0');
        return i % 5 === 4
          ? `${day}.11.2026;Плата Acme;0,00;60.000,00;90.000,00`
          : `${day}.11.2026;POS TINEX ${i};${(i + 1) * 100},00;0,00;90.000,00`;
      });

    it('reads "Износ на должење" and "Износ на побарување" as debit and credit', () => {
      const rows = parseCsv(
        ['Датум;Опис;Износ на должење;Износ на побарување;Салдо', ...lines(10)].join('\n'),
      );
      const map = detectColumns(rows)!;
      expect(map).toMatchObject({ amount: -1, debit: 2, credit: 3 });
      const read = readBankRows(rows, map);
      expect(read.filter((r) => r.amount < 0)).toHaveLength(8);
      expect(read.filter((r) => r.amount > 0).map((r) => r.amount)).toEqual([6000000, 6000000]);
      expect(hasNoSigns(read)).toBe(false);
    });

    it('treats two columns with the same header as debit and credit when lines fill one or the other', () => {
      const rows = parseCsv(['Датум;Опис;Износ;Износ;Салдо', ...lines(10)].join('\n'));
      const map = detectColumns(rows)!;
      expect(map).toMatchObject({ amount: -1, debit: 2, credit: 3 });
    });

    it('finds the pair with no header at all, the busier column being spending', () => {
      const rows = parseCsv(lines(10).join('\n'));
      const map = detectColumns(rows)!;
      expect(map).toMatchObject({ firstRow: 0, amount: -1, debit: 2, credit: 3 });
    });

    it('puts the busier column first even when it is on the right', () => {
      const rows = parseCsv(
        Array.from({ length: 8 }, (_, i) =>
          i < 2
            ? `0${i + 1}.11.2026;Плата;5.000,00;`
            : `0${i + 1}.11.2026;POS ${i};;${(i + 1) * 10},00`,
        ).join('\n'),
      );
      expect(detectColumns(rows)).toMatchObject({ debit: 3, credit: 2 });
    });

    it('does not take a running balance for a second amount column', () => {
      const rows = parseCsv(
        [
          'Date,Description,Amount,Balance',
          ...Array.from(
            { length: 8 },
            (_, i) => `2026-11-0${i + 1},Shop ${i},-${i + 1}0.00,900.00`,
          ),
        ].join('\n'),
      );
      expect(detectColumns(rows)).toMatchObject({ amount: 2, debit: -1, credit: -1 });
    });
  });

  it('flips unsigned amounts when told they are spending', () => {
    const rows = parseCsv('Date,Description,Amount\n2026-11-05,Coffee,100');
    const map = detectColumns(rows)!;
    expect(hasNoSigns(readBankRows(rows, map))).toBe(true);
    expect(readBankRows(rows, map, true)[0]!.amount).toBe(-10000);
  });
});

describe('readBillText', () => {
  const text = [
    'ТИНЕКС МАРКЕТ ДООЕЛ',
    'Скопје',
    'Леб 2 x 30,00 60,00',
    'Млеко 85,00',
    'ДДВ 18% 22,10',
    'ВКУПНО 1.245,00',
    'Датум: 05.11.2026 14:33',
  ].join('\n');

  it('reads merchant, total and date', () => {
    const own = { country: 'MK', currency: 'MKD', trip: null };
    expect(readBillText(text, own)).toEqual({
      merchant: 'ТИНЕКС МАРКЕТ ДООЕЛ',
      amount: 1245,
      currency: 'MKD',
      date: '2026-11-05',
      dateOptions: [],
      amountDoubt: false,
    });
  });

  it('notices euros', () => {
    expect(readBillText('Cafe Roma\nTotal € 7,50\n2026-11-05').currency).toBe('EUR');
  });

  it('falls back to the largest amount', () => {
    expect(readBillText('Shop\n12,00\n45,50\n8,00').amount).toBe(45.5);
  });
});

describe('readBillText on a Macedonian fiscal receipt', () => {
  const receipt = [
    'ФИСКАЛНА СМЕТКА',
    '#0104',
    'КОТОН МАГАЗАЦИЛИК ДООЕЛ СКОПЈЕ',
    'ЖЕЛЕЗНИЧКА 31,ТЦ ДИА',
    'PS10000018 ПАКЕТ STN 1 x 15,00 A',
    'TROUSERS 33 1 x 999,00 A',
    'TROUSERS 34 1 x 1799,00 A',
    'ПРОМЕТ ОД МАКЕДОНСКИ ПР. 0,00',
    'ВКУПНО ДДВ 429,10',
    'ВКУПЕН ПРОМЕТ 2813,00',
    'ВКУПНО ДДВ А=18,00% 429,10',
    'СО КАРТИЧКА 2813,00',
    '8174469 ДАТУМ 08.12.2026',
  ].join('\n');

  it('takes the total from the "ВКУПЕН ПРОМЕТ" line, not a barcode number', () => {
    expect(readBillText(receipt).amount).toBe(2813);
  });

  it('names the company, not the "ФИСКАЛНА СМЕТКА" heading', () => {
    expect(readBillText(receipt).merchant).toContain('КОТОН');
  });

  it('without a total line, uses the amount printed most often', () => {
    expect(readBillText('Shop\n99,00\n2813,00\nкартичка 2813,00').amount).toBe(2813);
  });
});

describe('readBillText with OCR slips from slashed zeros', () => {
  it('reads "2813,88" on the turnover line as 2813', () => {
    const text =
      'ПРОМЕТ ОД МАКЕДОНСКИ ПР. 8,88\nBKSNEH NPOMET 2813,88\nBAYNIHO ADB 429,18\nCO KAPTHMK 2813,08';
    expect(readBillText(text).amount).toBe(2813);
  });
});

describe('readBillText on a noisy read of a real receipt', () => {
  const noisy = [
    'КОТОН МАГАЗАЦИЛИК ДООЕЛ СКОПЈЕ',
    'BKYMHO MIB B=10, 00% 0,00',
    'ВКУПЕН ПРОМЕТ 2813,68',
    'СО КАРТИЧКА 2813,00',
    'ДАТУМ 06-12-2826 18:47:52',
  ].join('\n');

  it('corrects the cents from the payment line, the year from the century, and keeps the shop', () => {
    const bill = readBillText(noisy);
    expect(bill.amount).toBe(2813);
    expect(bill.date).toBe('2026-12-06');
    expect(bill.merchant).toContain('КОТОН');
  });
});

describe('readBillText on a dot-matrix fiscal receipt', () => {
  const garbled = [
    'Фвискелне СпПЕТ КА',
    '#008',
    'ГРИПБАР Д.0.0.Е.0. СКОПЈЕ',
    'БУЛЕВАР ЈАНЕ САНДАНСКИ 49',
    'ПРОМЕТ ОД МАКЕДОНСКИ ПР. 698,88',
    'ВКУПЕН ПРОНЕТ 28,8',
    'ВО ГОТОВО 2550,80',
  ].join('\n');

  it('names the shop without its legal form and city, and takes the total from the cash line', () => {
    const bill = readBillText(garbled);
    expect(bill.merchant).toBe('ГРИПБАР');
    expect(bill.amount).toBe(2550);
  });

  it('skips lines of OCR noise when looking for the shop', () => {
    const bill = readBillText(
      'aE NY ov I oF Sa TR: LL ER.\nГРИЛБАР Д.О.О.Е.Л. СКОПЈЕ\nВО ГОТОВО 2550,00',
    );
    expect(bill.merchant).toBe('ГРИЛБАР');
  });
});

describe('unsureOf with a doubtful total', () => {
  it('marks the amount unsure when the reader could not confirm it', () => {
    const bill = { merchant: 'ТОП ДРИНКС', amount: 548, date: '2026-12-09', amountDoubt: true };
    expect(unsureOf(bill, '2026-12-13').amount).toBe(true);
    expect(unsureOf({ ...bill, amountDoubt: false }, '2026-12-13').amount).toBe(false);
  });
});

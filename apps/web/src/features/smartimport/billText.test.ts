import { describe, expect, it } from 'vitest';
import { readBillText } from './billText';
import { findDate } from './receiptDay';

describe('readBillText on a noisy fiscal receipt', () => {
  // What on-device OCR actually returned for a photo of a Macedonian fiscal receipt: tax lines with
  // garbled letters, a misread "ВКУПЕН ПРОМЕТ", and the total only readable on the card line.
  const text = `SX
5 ШИСКАЛНА СМЕТКА
ЕЕ; “ HO100
TTT ВЕДЕНА- И YB03-3808 Д.О.О...
mg 34 3U-WWHAEH
ЖЕ ПОДРЧННИЦА БРОЈ 8 THOT LOM ГАПАКСИ т
og ФРАЊО KAY3 7-2/1-СКОПЈЕ
А ДАН.БРОЈ: 4030001418318 |
4 AB БРОЈ: МкцО30881418318 |
3 1 x 350,00
48 ЗАБ. ИГРА ПОГОДИ КОЈ - АВ 350,00 A §
Se 1x 15,08
3 КАРТОЛИНИ - РОД. 128/1 15,08 4 5:
та 1Х598,08 Е
е" CET (МИНА - КДЕР-Е YH, 599,00 A E.
=f ee mmm meme mmm =m 8
з. ПРОМЕТ ОД МАКЕДОНСКИ TP. 6,08 &
1 ВКУПНО AIR A=18,08% 0,00 5
RKYHO ДДВ B= 5,005 0,08,
ЧО ДДВ B-10,00% 0,00:
SKIHO ДДВ = 8,885 0,08:
4 ВКЈНО DIB 8,08 |
~J BIE [POET 5,8
4 ВКУПНО ДДВ 145,08
- BKYHO [IB A=18,00% 145,68
“4 BKYHO JIB B= 5,005 8,08
8 вкупно ДДВ B-18,00% 8,0
4 BKYHO JIB I= 8,085 8,08
СО КАРТИЧКА паци 955,08
$i е“
е ќ
ке .
| =
ии се
ЧАС 17:33:2
З1821

`;

  it('takes the total from the card line, not from a garbled tax line', () => {
    expect(readBillText(text).amount).toBe(955);
  });

  it('does not take a card amount from a line that merely mentions cards', () => {
    const read = readBillText('SHOP\nTotal 120,00\nPay by card up to 100.000 MKD');
    expect(read.amount).toBe(120);
  });
});

describe('readBillText in German and French', () => {
  it('reads a German receipt', () => {
    const bill = readBillText(
      [
        'REWE Markt GmbH',
        'Musterstr. 1',
        '10.12.2026',
        'Milch 1,19',
        'Brot 2,49',
        'Summe EUR 3,68',
        'MwSt 7% 0,24',
        'Gesamt 3,68',
        'Kartenzahlung 3,68',
      ].join('\n'),
    );
    expect(bill.amount).toBe(3.68);
    expect(bill.currency).toBe('EUR');
    expect(bill.date).toBe('2026-12-10');
    expect(bill.merchant).toMatch(/REWE/);
  });

  it('reads a French receipt', () => {
    const bill = readBillText(
      [
        'Boulangerie Dupont SARL',
        '10/12/2026',
        'Baguette 1,10',
        'Total TTC 12,50 €',
        'TVA 5,5% 0,65',
        'Carte bancaire 12,50',
      ].join('\n'),
    );
    expect(bill.amount).toBe(12.5);
    expect(bill.currency).toBe('EUR');
    expect(bill.date).toBe('2026-12-10');
  });

  describe('a Macedonian fiscal receipt with a street address under the company name', () => {
    const receipt = (taxLine: string, company = 'ГРАНАПРОМ - ЗУР [,0.0.Е.Й.') =>
      [
        'gHucKA/IHA CMETKA',
        'HB137',
        company,
        'УЛИЦА 7 260 С. ОРЕШАНИ ЗЕЙЕНИКОВО',
        'ЗУР МАРКЕТ bP.8',
        'БУЛЕВАР АСНОМ 52/1-1',
        'NAH. bPOJ: 4038082418891',
        'КЕСА ykpcHa мери 2х 38,00',
        'ПИНК CTAQ за чистеве',
        'подови 1/1 229,08 А',
        'ПРОМЕТ Of МАКЕДОНСКИ ПР. 152,00',
        'ВКУПНО ДДВ 14,27',
        'ВИУПЕН ПРОМЕТ 719,08 |',
        taxLine,
        'ВКУПНО ДДВ А=18,00% 74,90',
        '#81/433-315',
        'НА КРЕДИТ 719,00',
        'ДАТУМ 11-12-2026 17:50:34',
      ].join('\n');

    it('takes the grand total, not the tax total printed under it', () => {
      expect(readBillText(receipt('BAYNHO ДДВ 85,76.')).amount).toBe(719);
    });

    it('still takes the grand total when OCR garbled the word for tax', () => {
      expect(readBillText(receipt('ВКУПНО ЛЛВ 85,76')).amount).toBe(719);
    });

    it('does not take the street address as the seller', () => {
      const bill = readBillText(receipt('ВКУПНО ДДВ 85,76'));
      expect(bill.merchant).not.toMatch(/УЛИЦА|ОРЕШАНИ/);
      expect(bill.merchant).toMatch(/ЗУР|ГРАНАПРОМ/);
    });

    it('reads the date printed on the receipt', () => {
      expect(readBillText(receipt('ВКУПНО ДДВ 85,76')).date).toBe('2026-12-11');
    });
  });

  it('takes the amount charged "на кредит" when the total line was lost', () => {
    const bill = readBillText(
      ['ЗУР МАРКЕТ', 'леб 45,00', 'ВКУПНО ЛЛВ 6,86', 'НА КРЕДИТ 719,00'].join('\n'),
    );
    expect(bill.amount).toBe(719);
  });
});

describe('findDate', () => {
  it.each([
    ['11.12.2026 14:32', '2026-12-11'],
    ['11-12-2026', '2026-12-11'],
    ['11 . 12 . 2026', '2026-12-11'],
    ['1l.12.2O26', '2026-12-11'],
    ['11.12.202614:32', '2026-12-11'],
    ['11/12/26', '2026-12-11'],
  ])('reads %s', (line, expected) => {
    expect(findDate(['Fiscal receipt', line])).toBe(expected);
  });
  it('finds none when there is no date', () => {
    expect(findDate(['TOTAL 120.00'])).toBeNull();
  });
});

describe('readBillText on receipts with slashed zeros', () => {
  // Real on-device OCR of a ТОП ДРИНКС receipt (540,00 paid in cash): the slashed zeros came out as 8,
  // "ПРОМЕТ" as "ПРОНЕТ", and the cash line as "548,608", which used to be read as 548 608 denars.
  const topDrinks = `MCKAAA CHE TI
i no102
ТОП ДРИНКС 1.0.0
. СТРАШО ЕРБАПЧЕ 109-КОочани
ТОП ДРИНКС Д.0.0 ПОДР.3
. ПАНДИЛ ШИШКОВ 6: КОЧАНИ
Г  ДН.БРОЈ; 4913623521449
ДИВ БРОЈ: НИДО13023521449
| СКЛОСБРАЧРЕИ XEN 8 12 x 115,08
1 | - SCTAKAD 500,04 A
ПРОМЕТ ОД МАКЕДОНСКИ ПР. 8,00
| ВКУПНО ДДВ A<10,00% d, bb
ВКУПНО ДДВ b= 5,802 8,НВ
; . ВКУПНО ДДВ -B-10, 66% 8,88
; . ВКЧПНО ДДВ Г- 0,005 рап
| ВКУПНО ДДВ 8,88
БЕ ВКУПЕН ПРОНЕТ 548, 68
i: BKYIHO AB 82,37
A ВКУПНО ДДВ A=18,88% 82,37
ie ВКУПНО ДДВ B= 5,885 8,88
ф ВКУПНО ДДВ B=16,060% . 8,88
; ". ВКУПНО ДДВ T= 8,805 8,88
i. Rlagudarine, povelete pak
во.  Продавачкаежкиажтткко|29
вит . ВО ГОТОВО 548,608
те. Е f dy Не THI,
з ЗИ pk 1 („54 HAR
> го, AR spd
CA FE fie ТУ:
IGIG260 ДАТУМ 09-12-2026 20:12: (5
"и ФИ: MARE ORCA ПРОИЗВОДИ a !
wo! 38 HABE ДОБРО АС455111934
it ACAS5806hh)
gif CMETK,`;

  it('does not turn a misread payment line into a huge total', () => {
    const bill = readBillText(topDrinks);
    expect(bill.amount).toBe(540);
    expect(bill.date).toBe('2026-12-09');
  });

  it('puts the zeros back when the printed VAT only fits that total', () => {
    const text = 'ВКУПЕН ПРОМЕТ 548,88\nВКУПНО ДДВ 82,37';
    expect(readBillText(text).amount).toBe(540);
  });

  it('reads a total whose cents were lost, using the VAT line', () => {
    const text = `Cra
"Ny 0) e-
д.о.о
ТОП пр 3
. ПАНДИЛ 6.
ден.БР01, 401302 35240
ДДВ БРОJ: 3035, 00
СКЛОСБРАЧРЕИ ХЕЛЛ 8 15 y us
- SCTAKND
донски Пр. fp
А-18, 06% Рут
ВКУПНО ДДВ B= 5,0рз
ВКУПНО ДДВ -B=16, 662 44
ВКУПНО ДДВ I= 8,803 gan
ДДВ 8,88
ВКУПЕН ПРОМЕТ 548,
ВКУПНО ДДВ 82,37`;
    expect(readBillText(text).amount).toBe(540);
  });

  it('leaves a correct total alone', () => {
    expect(readBillText('ВКУПЕН ПРОМЕТ 719,00\nВКУПНО ДДВ 85,76').amount).toBe(719);
    // 8s that are really 8s stay: 880,00 with 134,24 VAT.
    expect(readBillText('ВКУПЕН ПРОМЕТ 880,00\nВКУПНО ДДВ 134,24').amount).toBe(880);
  });

  it('a card line confirms the total but never replaces it with a bigger number', () => {
    const text = 'ВКУПЕН ПРОМЕТ 719,00\nНА КРЕДИТ 8085800';
    expect(readBillText(text).amount).toBe(719);
  });

  it('strips a garbled company form from the shop name', () => {
    const bill = readBillText('ФИСКАЛНА СМЕТКА\nТОП ДРИНКС 1.0.0\nВКУПЕН ПРОМЕТ 540,00');
    expect(bill.merchant).toBe('ТОП ДРИНКС');
  });
});

describe('amountDoubt: when the total could not be confirmed', () => {
  it('is false for a clean receipt whose cash line and VAT agree', () => {
    const text = 'ВКУПЕН ПРОМЕТ 719,00\nВКУПНО ДДВ 85,76\nНА КРЕДИТ 719,00';
    expect(readBillText(text).amountDoubt).toBe(false);
  });

  it('is false when a total with cents has a cash line that agrees but no VAT to check', () => {
    expect(readBillText('ВКУПЕН ПРОМЕТ 300,00\nВО ГОТОВО 300,00').amountDoubt).toBe(false);
  });

  it('is false when the VAT confirms a total that the zeros had misled', () => {
    const bill = readBillText('ВКУПЕН ПРОМЕТ 548,88\nВКУПНО ДДВ 82,37');
    expect(bill.amount).toBe(540);
    expect(bill.amountDoubt).toBe(false);
  });

  it('is true when the total line was cut off and nothing confirms it', () => {
    const bill = readBillText('ВКУПЕН ПРОМЕТ 548,\nВКУПНО ДДВ 8,88');
    expect(bill.amount).toBe(548);
    expect(bill.amountDoubt).toBe(true);
  });

  it('is true when the cash line says something else than the total line', () => {
    const bill = readBillText('ВКУПЕН ПРОМЕТ 300,00\nВО ГОТОВО 450,00');
    expect(bill.amountDoubt).toBe(true);
  });

  it('is true when the total had to be taken from somewhere other than its own line', () => {
    expect(readBillText('Shop\n12,00\n45,50\n8,00').amountDoubt).toBe(true);
  });
});

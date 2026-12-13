import { beforeEach, describe, expect, it } from 'vitest';
import {
  fiscalIds,
  knownShop,
  receiptKey,
  rememberReceipt,
  rememberShop,
  seenReceipt,
  taxNumbers,
} from './scanMemory';

// What on-device OCR read from a real ТОП ДРИНКС receipt: the fiscal numbers, date and tax number all
// have a smudged character here and there.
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

beforeEach(() => localStorage.clear());

describe('reading the numbers printed on a receipt', () => {
  it('finds the fiscal numbers, whichever script OCR used for the letters', () => {
    expect(fiscalIds('AC455109483\nAC455109483')).toEqual(['AC455109483']);
    expect(fiscalIds('ДОБРО АС455111934')).toEqual(['AC455111934']);
    expect(fiscalIds('ABC455111934 no match')).toEqual([]);
  });

  it('builds a key from the fiscal number, the date and the minute', () => {
    const text = '0203654 ДАТУМ 11-12-2026 17:50:34\nAC455109483';
    expect(receiptKey(text)).toBe('AC455109483|2026-12-11|17:50');
    // The seconds are often smudged; the minute is what counts.
    expect(receiptKey(topDrinks)).toBe('AC455111934|2026-12-09|20:12');
  });

  it('gives no key when something is missing, rather than risk a false match', () => {
    expect(receiptKey('ДАТУМ 11-12-2026 17:50:34')).toBeNull();
    expect(receiptKey('AC455109483\nДАТУМ 11-12-2026')).toBeNull();
  });

  it('reads the tax number even with a smudged label', () => {
    expect(taxNumbers('ДАН.БРОЈ: 4013023521449\nДДВ БРОЈ: МК4013023521449')).toEqual([
      '4013023521449',
    ]);
    expect(taxNumbers(topDrinks)).toContain('4913623521449');
    expect(taxNumbers('Телефон 070123456789012')).toEqual([]);
  });
});

describe('remembering receipts and shops on this phone', () => {
  it('knows a receipt it has seen', () => {
    const key = 'AC455109483|2026-12-11|17:50';
    expect(seenReceipt(key)).toBe(false);
    rememberReceipt(key);
    expect(seenReceipt(key)).toBe(true);
    expect(seenReceipt('AC455109483|2026-12-11|17:51')).toBe(false);
  });

  it('recognises a shop by its tax number, even when OCR smudged a digit or two', () => {
    expect(knownShop(['4013023521449'])).toBeNull();
    rememberShop(['4013023521449'], '  ТОП ДРИНКС ');
    expect(knownShop(['4013023521449'])).toBe('ТОП ДРИНКС');
    // The real number with two smudged digits, as OCR read it above.
    expect(knownShop(['4913623521449'])).toBe('ТОП ДРИНКС');
    expect(knownShop(['4999993521449'])).toBeNull();
  });

  it('keeps the latest name a person gave a shop', () => {
    rememberShop(['4013023521449'], 'Топ Дринкс');
    rememberShop(['4013023521449'], 'ТОП ДРИНКС ДОО');
    expect(knownShop(['4013023521449'])).toBe('ТОП ДРИНКС ДОО');
  });

  it('survives a broken store', () => {
    localStorage.setItem('pp.receipts.v1', '{not json');
    localStorage.setItem('pp.vendors.v1', '[1,{"tax":5}]');
    expect(seenReceipt('x')).toBe(false);
    expect(knownShop(['4013023521449'])).toBeNull();
  });
});

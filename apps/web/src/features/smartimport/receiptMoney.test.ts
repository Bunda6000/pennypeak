import { beforeEach, describe, expect, it } from 'vitest';
import { readBillText } from './billText';
import { readInvoiceText } from './invoiceText';
import { currencyOf, printedCurrency, readTrip, rememberTrip } from './receiptMoney';

const mk = { country: 'MK', currency: 'MKD', trip: null };

describe('the currency printed on a receipt', () => {
  it.each([
    ['TOPLAM 842,00 TL', 'TRY'],
    ['TOPLAM ₺842,00', 'TRY'],
    ['Summe EUR 7,50\nBar EUR 10,00', 'EUR'],
    ['Total € 7,50\nThank you', 'EUR'],
    ['Vielen Dank für den Einkauf\nSumme 7,50 €', 'EUR'],
    ['За плаќање 540,00 ден.', 'MKD'],
    ['TOTAL $12.80', '$'],
    ['TOTAL US$12.80', 'USD'],
    ['TOTAL HK$128.00', 'HKD'],
    ['Att betala 84,00 kr', 'kr'],
    ['RAZEM 84,20 zł', 'PLN'],
    ['УКУПНО 1.240,00 дин', 'RSD'],
    ['Total £4.20', 'GBP'],
    ['TOPLAM 842,00', null],
    ['TRY OUR NEW MENU\nTOTAL 12.00', null],
  ])('%s', (text, currency) => {
    expect(printedCurrency(text)).toBe(currency);
  });

  it('goes by the receipt, then the trip, then the person', () => {
    const trip = { ...mk, trip: 'TRY' };
    expect(currencyOf('TOPLAM 842,00', mk)).toEqual({ currency: 'MKD', known: false });
    expect(currencyOf('TOPLAM 842,00', trip)).toEqual({ currency: 'TRY', known: true });
    expect(currencyOf('Total € 7,50', trip).currency).toBe('EUR');
    expect(currencyOf('ДДВ БРОЈ: MK4030001234567', trip).currency).toBe('MKD');
    expect(currencyOf('Total $7.50', { ...mk, trip: 'CAD' }).currency).toBe('CAD');
    expect(currencyOf('Total $7.50', mk).currency).toBe('USD');
    expect(currencyOf('Total € 7,50', { ...trip, chosen: 'CHF' }).currency).toBe('CHF');
  });
});

describe('a receipt from another country', () => {
  it('keeps the cents, which only Macedonian printers smudge', () => {
    expect(readBillText('Cafe Roma\nTOTALE € 7,80', mk).amount).toBe(7.8);
    expect(readBillText('Migros Market\nTOPLAM KDV 60,20\nTOPLAM 842,08 TL', mk)).toMatchObject({
      amount: 842.08,
      currency: 'TRY',
      merchant: 'Migros Market',
    });
  });

  it('reads the date as that country writes it, and gives both days when it cannot tell', () => {
    const us = { country: 'US', currency: 'USD', trip: null };
    const text = 'Corner Shop\n01/08/2026\nTOTAL $12.80';
    expect(readBillText(text, us).date).toBe('2026-01-08');
    expect(readBillText(text.replace('$', '€'), us).date).toBe('2026-08-01');
    expect(readBillText(text, mk)).toMatchObject({
      date: null,
      dateOptions: ['2026-01-08', '2026-08-01'],
    });
    expect(readInvoiceText(text, mk).isInvoice).toBe(false);
  });
});

describe('the currency of a trip', () => {
  beforeEach(() => localStorage.clear());

  it('is kept for two weeks after the last time it was chosen', () => {
    expect(readTrip('2026-12-26')).toBeNull();
    rememberTrip('TRY', '2026-12-26');
    expect(readTrip('2027-01-09')).toBe('TRY');
    expect(readTrip('2027-01-10')).toBeNull();
    rememberTrip(null, '2026-12-27');
    expect(readTrip('2026-12-27')).toBeNull();
  });
});

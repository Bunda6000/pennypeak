import { describe, expect, it } from 'vitest';
import { MAX_AI_TEXT, parseEmailBill, textForAi } from './email-bill-text.js';

const mail = { from: 'faktury@prad.example.pl', subject: 'Faktura 12', text: '', pdfs: [] };

describe('textForAi', () => {
  it('leaves out links, addresses and long numbers, and keeps amounts', () => {
    const text = textForAi({
      ...mail,
      text: 'Jan (jan@home.pl) https://pay.example/?t=abc\nIBAN PL61 1090 1014 0000 0712 1981 2874\nKarta 4111 1111 1111 1111\nKonto 123456789012\nKwota 125000 Ft, 1 240,50 zł do 08.01.2027',
    });
    expect(text).not.toMatch(/home\.pl|pay\.example|1090|4111|123456789012/);
    expect(text).toContain('125000 Ft, 1 240,50 zł do 08.01.2027');
    expect(text).toContain('Sender: prad.example.pl');
    expect(text).not.toContain('faktury@');
  });

  it('is cut, with room for the PDF', () => {
    const text = textForAi({ ...mail, text: 'a '.repeat(9_000), pdfs: ['Kwota 84,20 zł'] });
    expect(text.length).toBeLessThanOrEqual(MAX_AI_TEXT);
    expect(text).toContain('84,20');
  });
});

describe('parseEmailBill', () => {
  const place = { country: 'MK', currency: 'MKD' };
  const sent = 'Subject: Faktura 12\nKwota do zapłaty: 1.240,50 zł do 08.01.2027. Nr FV/7';
  const read = (over: Record<string, unknown>, text = sent) =>
    parseEmailBill(
      `Here: ${JSON.stringify({
        type: 'bill',
        amount: 1240.5,
        currency: 'PLN',
        date: '2027-01-08',
        dateAsWritten: '08.01.2027',
        reference: 'FV/7',
        for: 'electricity',
        ...over,
      })}`,
      text,
      mail,
      place,
      '2026-12-26',
    );

  it('takes what is written in the email', () => {
    expect(read({})).toMatchObject({
      kind: 'invoice',
      amountMinor: 124_050,
      currency: 'PLN',
      dueDate: '2027-01-08',
      reference: 'FV/7',
      billType: 'electricity',
    });
  });

  it.each([
    ['an amount that is not in the email', { amount: 99 }],
    ['no amount', { amount: null }],
    ['advertising', { type: 'other' }],
    ['a negative amount', { amount: -1240.5 }],
  ])('refuses %s', (_, over) => {
    expect(read(over)).toBeNull();
  });

  it('drops a date or number that is not in the email', () => {
    expect(
      read({ dateAsWritten: '9 stycznia', reference: 'X-1', currency: 'zloty' }),
    ).toMatchObject({ dueDate: null, reference: null, currency: null });
    expect(read({ date: '2027-02-31', dateAsWritten: 'Faktura' })?.dueDate).toBeNull();
  });

  it('reads the day by our own rules when it is only numbers', () => {
    const text = 'Total $84.20, vence 01/08/2027';
    const over = { amount: 84.2, currency: '$', date: '2027-01-08', dateAsWritten: '01/08/2027' };
    expect(read(over, text)).toMatchObject({
      dueDate: null,
      dueOptions: ['2027-01-08', '2027-08-01'],
    });
  });

  it('reads a month in words from the model, and full-width digits', () => {
    const words = {
      amount: 84,
      currency: 'EUR',
      date: '2027-01-08',
      dateAsWritten: '8 gennaio 2027',
    };
    expect(read(words, 'Totale 84 € entro 8 gennaio 2027')?.dueDate).toBe('2027-01-08');
    expect(parseEmailBill('nope', sent, mail, place, '2026-12-26')).toBeNull();
    expect(textForAi({ ...mail, text: '\uff18\uff14\uff10\u5186' })).toContain('840円');
  });

  it('keeps a payment as a payment', () => {
    expect(read({ type: 'payment' })).toMatchObject({
      kind: 'payment',
      paidOn: '2027-01-08',
      dueDate: null,
    });
  });
});

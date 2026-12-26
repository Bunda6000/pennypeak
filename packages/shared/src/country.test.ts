import { describe, expect, it } from 'vitest';
import { readAttachment, readWithAttachments } from './bill-attachment.js';
import { billTypeOf } from './bill-type.js';
import { emailCurrency, readEmail } from './bill-reader.js';
import {
  convertWith,
  COUNTRY_CODES,
  countryCurrency,
  isCountryCode,
  type ReaderPlace,
} from './country.js';
import { asWritten, dayOrder, numericDay } from './written-day.js';

const at = (country: string | null, currency: string | null = null): ReaderPlace => ({
  country,
  currency,
});

describe('countries', () => {
  it('has every country once, with a currency', () => {
    expect(COUNTRY_CODES).toHaveLength(244); // every inhabited one
    expect(COUNTRY_CODES.every((c) => /^[A-Z]{3}$/.test(countryCurrency(c)!))).toBe(true);
    expect(isCountryCode('MK')).toBe(true);
    expect(isCountryCode('ZZ')).toBe(false);
  });
});

describe('days written in numbers', () => {
  it.each([
    ['at home in the US', 'pay by 01/08/2027', 'USD', at('US', 'USD'), 'month-first'],
    ['at home in the UK', 'pay by 01/08/2027', 'GBP', at('GB', 'GBP'), 'day-first'],
    ['an American in France', '01/08/2027', 'EUR', at('US', 'USD'), 'day-first'],
    ['a Macedonian with a US bill', '01/08/2027', 'USD', at('MK', 'MKD'), null],
    ['Canada writes both', '01/08/2027', 'CAD', at('CA', 'CAD'), null],
    [
      'another day on the bill shows it',
      '12/20/2026 01/08/2027',
      'USD',
      at('MK', 'MKD'),
      'month-first',
    ],
    ['no country said, dollars', '01/08/2027', 'USD', at(null, 'USD'), null],
    ['no country said, denars', '01/08/2027', 'MKD', at(null, 'MKD'), 'day-first'],
  ] as const)('%s', (_, text, money, place, order) => {
    expect(dayOrder(text, money, place)).toBe(order);
  });

  it('gives the day, or the two it could be', () => {
    expect(numericDay('01/08/2027', 'month-first')?.day).toBe('2027-01-08');
    expect(numericDay('01/08/2027', 'day-first')?.day).toBe('2027-08-01');
    expect(numericDay('01.08.2027', 'month-first')?.day).toBe('2027-08-01');
    expect(numericDay('01/18/27', 'day-first')?.day).toBe('2027-01-18');
    expect(numericDay('05/05/2027', null)?.day).toBe('2027-05-05');
    const both = numericDay('01/08/2027', null)!;
    expect(both).toEqual({ day: null, options: ['2027-01-08', '2027-08-01'] });
    expect(asWritten(both.options)).toBe('01/08/2027');
    expect(numericDay('8 January', null)).toBeNull();
  });
});

describe('signs that several countries use', () => {
  it('are the money of the country, then of the person', () => {
    expect(emailCurrency('$', 'MKD')).toBe('USD');
    expect(emailCurrency('$', 'MKD', 'CA')).toBe('CAD');
    expect(emailCurrency('$', 'AUD', 'MK')).toBe('AUD');
    expect(emailCurrency('kr', 'EUR', 'NO')).toBe('NOK');
    expect(emailCurrency('EUR', 'USD', 'US')).toBe('EUR');
    expect(emailCurrency(null, 'MKD', 'US')).toBe('MKD');
  });
});

it('converts between two currencies of a list', () => {
  const rates = { day: '2026-12-25', worth: { MKD: 1, TRY: 1.33551 } };
  expect(convertWith(rates, 84_200, 'TRY', 'MKD')).toEqual({
    amountMinor: 112_450,
    rate: 1.33551,
    rateDay: '2026-12-25',
  });
  expect(convertWith(rates, 84_200, 'VND', 'MKD')).toBeNull();
});

it.each([
  ['bills@thameswater.co.uk', 'Your bill', 'water'],
  ['no-reply@octopusenergy.example', 'Your bill', 'electricity'],
  ['rechnung@telekom.de', 'Ihre Rechnung', 'phone'],
  ['info@waterstones.example', 'Your order', null],
])('%s: "%s" is about %s', (from, subject, type) => {
  expect(billTypeOf({ from, subject, text: 'Call us by phone.' })).toBe(type);
});

describe('emails', () => {
  it('takes the clear day of the PDF over the unclear one of the email', () => {
    const said = readEmail(
      { from: 'a@b.example', subject: 'Invoice', text: 'Amount due: $84.20. Due date: 01/08/2027' },
      at('MK', 'MKD'),
    );
    expect(said).toMatchObject({ dueDate: null, dueOptions: ['2027-01-08', '2027-08-01'] });
    const pdf = { fileName: 'a.pdf', text: 'Amount due: $84.20\nDue date: January 8, 2027' };
    expect(readAttachment(pdf).dueDate).toBe('2027-01-08');
    expect(readWithAttachments(said, [pdf])[0]).toMatchObject({
      dueDate: '2027-01-08',
      dueOptions: [],
    });
  });

  it.each([
    ['Your bill of $84.20 is due on January 8, 2027.', 'Your statement', 8420, '2027-01-08'],
    ['Montant : 84,20 €. À régler avant le 8 janvier 2027', 'Votre facture', 8420, '2027-01-08'],
  ])('reads "%s"', (text, subject, amountMinor, dueDate) => {
    expect(readEmail({ from: '', subject, text })).toMatchObject({ amountMinor, dueDate });
  });
});

import { describe, expect, it } from 'vitest';
import { emailCurrency, parseDay, parseMoney, readEmail } from './bill-reader.js';

// Invented numbers and names, laid out the way the real emails are.
const WATER_INVOICE = `Почитувани,
Вашата сметка за месец 11-2026 со број 95000000000001 и рок на плаќање 20.12.2026 за број на претплатник 0000001 изнесува 999.00 денари. Во прилог можете да ја погледнете содржината на Вашата сметка во PDF формат.
Плаќањето на Вашите сметки без провизија може да го извршите онлајн.`;

const WATER_PAYMENT = `Потврда за извршена уплата
Број на трансакција: 1234567 во износ од: 1,818.00 денари
Сметки:
ВМБ
Фолио број
Месец-година
Износ
0000001
95000000000002
8-2026
824.00
0000001
95000000000003
9-2026
994.00
Со почит,`;

const TELEKOM_INVOICE = `
   Е-СМЕТКА
   ЗА ИНТЕГРИРАНИ УСЛУГИ ЗА
МЕСЕЦ 11/2026
Код на претплатник:
1.00000001
Број на сметка:
100000000001
Рок за плаќање:
21.12.2026
Износ:
4520 ден.
   Платете`;

const TELEKOM_PAYMENT = `Makedonski Telekom - Потврда за плаќање
Вашето електронско плаќање сметки преку Telekom MK мобилната апликација е успешно извршено на 05.12.2026 09:57.
#
Сметка
Тип на сметка
Износ
Статус
1
100000000001
Сметка за мобилни или интегрирани услуги
4.520,00
ПЛАТЕНО
Вкупен износ:
4.520,00 ден.`;

describe('parseMoney', () => {
  it.each([
    ['999.00', 99_900],
    ['4.520,00', 452_000],
    ['1,818.00', 181_800],
    ['4520', 452_000],
    ['1.234.567', 123_456_700],
  ])('reads %s', (text, minor) => expect(parseMoney(text)).toBe(minor));

  it('refuses what is not an amount', () => {
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('0')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });
});

describe('parseDay', () => {
  it('reads day.month.year and day/month/year', () => {
    expect(parseDay('20.12.2026')).toBe('2026-12-20');
    expect(parseDay('5/1/2027')).toBe('2027-01-05');
  });
  it('refuses days that do not exist', () => {
    expect(parseDay('31.02.2026')).toBeNull();
    expect(parseDay('hello')).toBeNull();
  });
});

describe('readEmail: water company', () => {
  const from = '"JP Vodovod" <no-reply@vodovod-skopje.com.mk>';

  it('reads an invoice', () => {
    const r = readEmail({ from, subject: 'Достава на сметка', text: WATER_INVOICE });
    expect(r).toMatchObject({
      kind: 'invoice',
      sender: 'vodovod',
      amountMinor: 99_900,
      dueDate: '2026-12-20',
      reference: '95000000000001',
      customerRef: '0000001',
    });
  });

  it('reads a payment that covers two invoices', () => {
    const r = readEmail({
      from,
      subject: 'Емаил за успешно плаќање сметки',
      text: WATER_PAYMENT,
    });
    expect(r.kind).toBe('payment');
    expect(r.amountMinor).toBe(181_800);
    expect(r.paid).toEqual([
      { reference: '95000000000002', amountMinor: 82_400, period: '2026-08' },
      { reference: '95000000000003', amountMinor: 99_400, period: '2026-09' },
    ]);
  });

  it('notes late interest on an invoice', () => {
    const r = readEmail({
      from,
      subject: 'Достава на сметка',
      text: `${WATER_INVOICE} Камата: 10.00`,
    });
    expect(r.hasInterest).toBe(true);
  });
});

describe('readEmail: Telekom', () => {
  const from = 'Makedonski Telekom <e-smetka@smetki.telekom.mk>';

  it('reads an invoice', () => {
    const r = readEmail({
      from,
      subject: 'Вашата електронска сметка за интегрирани услуги',
      text: TELEKOM_INVOICE,
    });
    expect(r).toMatchObject({
      kind: 'invoice',
      sender: 'telekom',
      amountMinor: 452_000,
      dueDate: '2026-12-21',
      reference: '100000000001',
      customerRef: '1.00000001',
    });
  });

  it('reads a payment confirmation and the day it was paid', () => {
    const r = readEmail({
      from: '<esmetka@telekom.mk>',
      subject: 'Потврда за плаќање',
      text: TELEKOM_PAYMENT,
    });
    expect(r).toMatchObject({
      kind: 'payment',
      sender: 'telekom',
      paidOn: '2026-12-05',
      amountMinor: 452_000,
    });
    expect(r.paid).toEqual([{ reference: '100000000001', amountMinor: 452_000, period: null }]);
  });
});

describe('readEmail: other senders', () => {
  it('guesses amount and due date from the words', () => {
    const r = readEmail({
      from: 'billing@power.example',
      subject: 'Your invoice',
      text: 'Invoice number: INV-2026-77. Amount due: 58.20 EUR. Due date: 14.12.2026',
    });
    expect(r).toMatchObject({
      kind: 'invoice',
      sender: 'generic',
      dueDate: '2026-12-14',
      reference: 'INV-2026-77',
    });
    expect(r.amountMinor).toBe(5_820);
  });

  it('says unknown for mail that is not a bill', () => {
    expect(
      readEmail({ from: 'friend@example.com', subject: 'Lunch?', text: 'Are you free on Friday?' }),
    ).toMatchObject({
      kind: 'unknown',
      amountMinor: null,
    });
  });
});

describe('English bills from other senders', () => {
  const read = (subject: string, text: string, from = 'billing@power.example.com') =>
    readEmail({ from, subject, text });

  it('reads a utility invoice with a currency symbol and a written date', () => {
    const r = read(
      'Your December bill is ready',
      `Hi there,
Your latest bill is ready.
Invoice number: INV-2026-0042
Account number: 12345678
Amount due: £1,234.56
Payment due: 21 December 2026
Late payment charges may apply.`,
    );
    expect(r).toMatchObject({
      kind: 'invoice',
      sender: 'generic',
      amountMinor: 123_456,
      dueDate: '2026-12-21',
      reference: 'INV-2026-0042',
      customerRef: '12345678',
      hasInterest: true,
    });
  });

  it('reads a month-first date and a bare euro amount', () => {
    const r = read(
      'Invoice 9981',
      'Total due: 89.90 EUR. Due date: December 5th, 2026. Invoice no. 9981',
    );
    expect(r).toMatchObject({ kind: 'invoice', amountMinor: 8_990, dueDate: '2026-12-05' });
  });

  it('reads an ISO date and a dollar amount', () => {
    const r = read('Statement', 'Balance due $42.10 pay by 2026-12-30');
    expect(r).toMatchObject({ kind: 'invoice', amountMinor: 4_210, dueDate: '2026-12-30' });
  });

  it('does not take an unrelated "total" without a currency as the amount', () => {
    const r = read('Your bill', 'Total usage this month: 245 kWh. Amount due: 61.30 USD');
    expect(r.amountMinor).toBe(6_130);
    const none = read('Your bill', 'Total usage this month: 245 kWh.');
    expect(none.amountMinor).toBeNull();
  });

  it('reads a payment confirmation and the day it was paid', () => {
    const r = read(
      'Payment received - thank you',
      'We have received your payment of £61.30 on 3 December 2026. Paid on: 3 December 2026.',
    );
    expect(r).toMatchObject({ kind: 'payment', amountMinor: 6_130, paidOn: '2026-12-03' });
  });

  it('is not fooled by "unpaid" or "if already paid" in an invoice', () => {
    const r = read(
      'Invoice 77',
      'Amount due: €20.00. Due date: 15/12/2026. If you have already paid, please ignore this email.',
    );
    expect(r).toMatchObject({ kind: 'invoice', amountMinor: 2_000, dueDate: '2026-12-15' });
  });

  it('gives nothing for mail that is not a bill', () => {
    expect(read('Lunch tomorrow?', 'Are you free at 1pm?')).toMatchObject({
      kind: 'unknown',
      amountMinor: null,
    });
  });
});

describe('an amount is never a date', () => {
  it('skips "рок за плаќање" and finds the amount after it', () => {
    const r = readEmail({
      from: '',
      subject: 'invoice',
      text: 'Број на сметка: 100000000001 Рок за плаќање: 21.12.2026 Износ: 4520 ден.',
    });
    expect(r.amountMinor).toBe(452_000);
    expect(r.dueDate).toBe('2026-12-21');
  });
});

describe('EVN electricity bills', () => {
  it('reads the amount, the due date after "до", the number and the customer from the email', () => {
    const r = readEmail({
      from: 'efaktura@evnservice.mk',
      subject: 'Вашата фактура од EVN Home 1100000001',
      text: 'Во прилог на оваа порака е Вашата фактура за електрична енергија ФЕ-1100000001 за број на корисник 100000001, на износ од 3695.00 денари и со рок на плаќање до 08.01.2027.',
    });
    expect(r).toMatchObject({
      kind: 'invoice',
      amountMinor: 369_500,
      dueDate: '2027-01-08',
      reference: '1100000001',
      customerRef: '100000001',
    });
  });

  it('takes this bill from the PDF, not the total with earlier unpaid bills', () => {
    const r = readEmail({
      from: '',
      subject: 'invoice',
      text: 'Број на корисник: 100000001 | Фактура број: 1100000001 - 0 | Фактура за период 12.11.2026 - 11.12.2026 | Законска казнена камата 59,00 | Износ за плаќање по фактура со рок до 08.01.2027 3.695,00 | Заостанат долг 7.433,00 | Вкупно за плаќање 11.128,00',
    });
    expect(r).toMatchObject({
      amountMinor: 369_500,
      dueDate: '2027-01-08',
      reference: '1100000001',
      customerRef: '100000001',
      hasInterest: true,
    });
  });
});

describe('the currency of an amount', () => {
  const read = (text: string) => readEmail({ from: 'a@b.test', subject: 'Invoice', text });
  it.each([
    ['Total $20.00', '$'],
    ['Amount due: US$20.00', 'USD'],
    ['Amount due $20.00 CAD', 'CAD'],
    ['Total: 20.00 USD', 'USD'],
    ['Amount due: 20.00 €', 'EUR'],
    ['Amount due: EUR 20.00', 'EUR'],
    ['Rechnungsbetrag: 20,00 €', 'EUR'],
    ['Total £20.00', 'GBP'],
    ['Износ: 20 ден.', 'MKD'],
    ['на износ од 20.00 денари', 'MKD'],
    ['Currency: CHF. Amount due: 20.00', 'CHF'],
    ['Amount due: 20.00. All amounts in SGD.', 'SGD'],
    ['Amount due: 20.00', null],
  ])('%s', (text, currency) => {
    expect(read(text)).toMatchObject({ amountMinor: 2_000, currency });
  });

  it('reads "$" and "¥" as the own currency when it is written that way', () => {
    expect(emailCurrency('$', 'MKD')).toBe('USD');
    expect(emailCurrency('$', 'AUD')).toBe('AUD');
    expect(emailCurrency('¥', 'CNY')).toBe('CNY');
    expect(emailCurrency('¥', 'EUR')).toBe('JPY');
    expect(emailCurrency(null, 'MKD')).toBe('MKD');
    expect(emailCurrency('EUR', 'MKD')).toBe('EUR');
  });
});

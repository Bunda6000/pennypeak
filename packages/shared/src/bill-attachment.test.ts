import { describe, expect, it } from 'vitest';
import {
  looksLikeBillName,
  needsAttachment,
  readAttachment,
  readWithAttachments,
} from './bill-attachment.js';
import { readEmail } from './bill-reader.js';

const email = (subject: string, text = '') => readEmail({ from: 'a@power.test', subject, text });
const pdf = (text: string, fileName = 'invoice.pdf') => ({ fileName, text });
const BILL = 'Invoice number: 2026-77\nDue date: 28.12.2026\nAmount due: 3,285.00';

describe('readAttachment', () => {
  it.each([
    [
      'Macedonian',
      'Фактура број: 12/2026\nРок на плаќање: 28.12.2026\nВкупно за плаќање: 3.285,00',
    ],
    [
      'German',
      'Rechnungsnummer: RE-1207\nZahlbar bis 28. Dezember 2026\nRechnungsbetrag: 3.285,00 €',
    ],
    ['French', "Facture n° F-1207\nDate d'échéance : 28 décembre 2026\nNet à payer : 3 285,00 €"],
  ])('reads a %s bill', (_language, text) => {
    const read = readAttachment(pdf(text));
    expect(read).toMatchObject({ kind: 'invoice', amountMinor: 328_500, dueDate: '2026-12-28' });
    expect(read.reference).toBeTruthy();
  });

  it('is a bill when it says when to pay, even if it lists what was paid before', () => {
    const text = `Претходно платено: 100,00\n${BILL}`;
    expect(readAttachment(pdf(text, 'potvrda.pdf')).kind).toBe('invoice');
  });

  it('is a payment when its name or text says so', () => {
    const text = 'Payment received on 20.12.2026\nTotal: EUR 50.00';
    expect(readAttachment(pdf(text, 'payment-receipt.pdf'))).toMatchObject({
      kind: 'payment',
      amountMinor: 5_000,
    });
  });
});

describe('readWithAttachments', () => {
  it('fills in what the email leaves out', () => {
    const said = email('Your invoice', 'Please find your invoice attached.');
    expect(needsAttachment(said)).toBe(true);
    expect(readWithAttachments(said, [pdf(BILL)])).toEqual([
      expect.objectContaining({
        kind: 'invoice',
        amountMinor: 328_500,
        dueDate: '2026-12-28',
        reference: '2026-77',
      }),
    ]);
  });

  it('keeps what the email does say', () => {
    const said = email('Your invoice', 'Amount due: 100.00');
    expect(readWithAttachments(said, [pdf(BILL)])[0]).toMatchObject({
      amountMinor: 10_000,
      dueDate: '2026-12-28',
    });
    expect(needsAttachment(email('Invoice', 'Amount due: 5.00 Due date: 1.12.2026'))).toBe(false);
  });

  it('finds a bill in an email that says nothing about one', () => {
    expect(readWithAttachments(email('December'), [pdf(BILL)])[0]?.kind).toBe('invoice');
  });

  it('takes the invoice number of a payment, which finds the planned bill', () => {
    const said = email('Payment confirmation', 'Total: EUR 3,285.00');
    expect(readWithAttachments(said, [pdf(BILL)])[0]).toMatchObject({
      kind: 'payment',
      paid: [{ reference: '2026-77' }],
    });
  });

  it('gives one bill for each PDF that is a bill of its own, and the same one only once', () => {
    const other = BILL.replace('2026-77', '2026-78');
    const read = readWithAttachments(email('Invoices'), [pdf(BILL), pdf(other), pdf(BILL)]);
    expect(read.map((r) => r.reference)).toEqual(['2026-77', '2026-78']);
  });

  it('leaves the email as it was when the PDF is not a bill', () => {
    const said = email('Holiday photos');
    expect(readWithAttachments(said, [pdf('Terms and conditions. Total 12 pages.')])).toEqual([
      said,
    ]);
  });
});

describe('looksLikeBillName', () => {
  it('knows bills by name', () => {
    for (const name of ['Smetka_11-2026.pdf', 'Фактура.pdf', 'Rechnung 5.pdf', 'e-bill.pdf'])
      expect(looksLikeBillName(name)).toBe(true);
    expect(looksLikeBillName('contract.pdf')).toBe(false);
  });
});

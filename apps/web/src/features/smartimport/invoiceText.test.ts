import { describe, expect, it } from 'vitest';
import { readInvoiceText } from './invoiceText';

// Invented numbers, laid out the way the real invoices read.
const TELEKOM = `Makedonski Telekom
Е-СМЕТКА ЗА ИНТЕГРИРАНИ УСЛУГИ
Код на претплатник: 1.00000001
Број на сметка: 100000000001
Рок за плаќање: 21.12.2026
Износ: 4520 ден.`;

const ENGLISH = `Power Company Ltd
Invoice number: INV-2026-0042
Amount due: £61.30
Payment due: 21 December 2026`;

describe('readInvoiceText', () => {
  it('reads the amount due, invoice number and due date of a Macedonian invoice', () => {
    const r = readInvoiceText(TELEKOM);
    expect(r).toMatchObject({
      isInvoice: true,
      amount: 4520,
      reference: '100000000001',
      dueDate: '2026-12-21',
    });
  });

  it('reads an English invoice', () => {
    const r = readInvoiceText(ENGLISH);
    expect(r).toMatchObject({
      isInvoice: true,
      amount: 61.3,
      reference: 'INV-2026-0042',
      dueDate: '2026-12-21',
    });
  });

  it('leaves a shop receipt to the receipt reader', () => {
    const receipt = `ТИНЕКС МАРКЕТ ДООЕЛ
ФИСКАЛНА СМЕТКА
Леб 45,00
ВКУПНО 120,00
Картичка 120,00
12.11.2026`;
    const r = readInvoiceText(receipt);
    expect(r.isInvoice).toBe(false);
    expect(r.reference).toBeNull();
    expect(r.amount).toBe(120);
  });
});

describe('readInvoiceText amount doubt', () => {
  it('does not doubt the labelled amount due of an invoice', () => {
    const bill = readInvoiceText(
      'Фактура бр. 2026-118\nРок за плаќање: 20.12.2026\nИзнос за плаќање: 1.250,00 ден',
    );
    expect(bill.isInvoice).toBe(true);
    expect(bill.amountDoubt).toBe(false);
  });
});

import { HttpException } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillsService } from '../bills/bills.service.js';
import { DEFAULT_CATEGORY_GROUPS } from '../categories/categories.seed.js';
import { ObligationsService } from '../obligations/obligations.service.js';
import { InMemoryBills } from '../testing/bills-fake.js';
import { FakeClock, InMemoryCategories, InMemoryUsers } from '../testing/fakes.js';
import { InMemoryInbox } from '../testing/inbox-fake.js';
import type { Conversion, ExchangeRates } from './exchange-rates.js';
import { InMemoryObligations } from '../testing/obligations-fake.js';
import { InMemoryTransactions } from '../testing/transactions-fake.js';
import { TransactionsService } from '../transactions/transactions.service.js';
import {
  addressFor,
  InboundEmailService,
  senderAddress,
  tokenFromAddress,
} from './inbound-email.service.js';
import { isInboundAuthorized } from './inbound-email.controller.js';

const A = 'user-a';
const B = 'user-b';

// Invented numbers, laid out like the real emails.
const TELEKOM_INVOICE = {
  from: 'e-smetka@smetki.telekom.mk',
  subject: 'Вашата електронска сметка за интегрирани услуги',
  text: `Код на претплатник:
1.00000001
Број на сметка:
100000000001
Рок за плаќање:
21.12.2026
Износ:
4520 ден.`,
};
const TELEKOM_PAYMENT = {
  from: 'esmetka@telekom.mk',
  subject: 'Потврда за плаќање',
  text: `Вашето електронско плаќање е успешно извршено на 05.11.2026 09:57.
1
100000000001
Сметка за мобилни или интегрирани услуги
4.520,00
ПЛАТЕНО
Вкупен износ:
4.520,00 ден.`,
};

let inbox: InMemoryInbox;
const RATE: Conversion | null = {
  amountMinor: 114_989,
  rate: 57.4946,
  rateDay: '2026-11-07',
};
let rates: { convert: ReturnType<typeof vi.fn> };
let obligations: InMemoryObligations;
let obligationsService: ObligationsService;
let categories: InMemoryCategories;
let bills: BillsService;
let service: InboundEmailService;
let transactions: InMemoryTransactions;

beforeEach(async () => {
  categories = new InMemoryCategories();
  await categories.seedDefaultsOnce(A, DEFAULT_CATEGORY_GROUPS);
  await categories.seedDefaultsOnce(B, DEFAULT_CATEGORY_GROUPS);
  const clock = new FakeClock(); // 2026-11-08
  const nameOf = (userId: string, id: string) =>
    categories.categories.find((c) => c.userId === userId && c.id === id)!.name;
  obligations = new InMemoryObligations(nameOf, () => clock.now().toISOString().slice(0, 7));
  transactions = new InMemoryTransactions(nameOf);
  obligationsService = new ObligationsService(obligations, categories);
  const billRecords = new InMemoryBills(obligations, transactions);
  bills = new BillsService(billRecords, obligations, clock);
  inbox = new InMemoryInbox();
  const users = new InMemoryUsers();
  users.rows.push(
    { id: A, baseCurrency: 'MKD' } as (typeof users.rows)[number],
    { id: B, baseCurrency: 'USD' } as (typeof users.rows)[number],
  );
  rates = { convert: vi.fn(async () => RATE) };
  service = new InboundEmailService(
    inbox,
    billRecords,
    categories,
    bills,
    obligationsService,
    new TransactionsService(transactions, categories, clock),
    clock,
    users,
    rates as unknown as ExchangeRates,
  );
});

async function phoneBill(month = '2026-12') {
  const o = await obligationsService.create(A, {
    recurrence: 'monthly',
    name: 'Phone',
    payee: 'Telekom',
    categoryId: categories.categories.find((c) => c.userId === A && c.name === 'Electricity')!.id,
    expectedAmountMinor: 400_000,
    dueDay: 21,
    startMonth: '2026-12',
  } as never);
  await bills.generate(A, month);
  const list = (await bills.list(A, month)).bills;
  return { obligationId: o.id, bill: list.find((b) => b.obligationId === o.id)! };
}

async function failure(call: Promise<unknown>): Promise<HttpException> {
  try {
    await call;
  } catch (error) {
    if (error instanceof HttpException) return error;
    throw error;
  }
  throw new Error('Expected the call to fail');
}

describe('paste', () => {
  it("keeps each user's emails apart", async () => {
    await service.paste(A, TELEKOM_INVOICE);
    expect((await service.list(A)).items).toHaveLength(1);
    expect((await service.list(B)).items).toHaveLength(0);
  });

  it('ignores mail that is not about a bill, and the same email twice', async () => {
    await service.paste(A, { from: 'friend@x.test', subject: 'Lunch?', text: 'Are you free?' });
    expect(inbox.rows).toHaveLength(0);
    await service.paste(A, TELEKOM_INVOICE);
    expect(await service.paste(A, TELEKOM_INVOICE)).toEqual({ accepted: false });
    expect(inbox.rows).toHaveLength(1);
  });

  it('reads an HTML-only email', async () => {
    const html = `<html><body><p>Број на сметка:</p><p>100000000001</p><p>Рок за плаќање:</p><p>21.12.2026</p><p>Износ:</p><p>4520 ден.</p></body></html>`;
    await service.paste(A, {
      from: TELEKOM_INVOICE.from,
      subject: TELEKOM_INVOICE.subject,
      html,
    } as never);
    expect(inbox.rows[0]).toMatchObject({ kind: 'invoice', amountMinor: 452_000 });
  });
});

describe('confirming an invoice', () => {
  it('sets the real amount and invoice number on the chosen bill', async () => {
    const { bill } = await phoneBill();
    await service.paste(A, TELEKOM_INVOICE);
    const id = inbox.rows[0]!.id;
    const after = await service.confirm(A, id, [bill.id]);
    expect(after.items).toHaveLength(0);
    const updated = (await bills.list(A, '2026-12')).bills.find((b) => b.id === bill.id)!;
    expect(updated.actualAmountMinor).toBe(452_000);
    expect(updated.invoiceRef).toBe('100000000001');
    expect(inbox.rows[0]).toMatchObject({ status: 'applied' });
  });

  it('suggests the same obligation next time from the same sender', async () => {
    const { bill, obligationId } = await phoneBill();
    await service.paste(A, TELEKOM_INVOICE);
    await service.confirm(A, inbox.rows[0]!.id, [bill.id]);
    await service.paste(A, {
      ...TELEKOM_INVOICE,
      text: TELEKOM_INVOICE.text.replace('100000000001', '100000000002'),
    });
    const items = (await service.list(A)).items;
    expect(items).toHaveLength(1);
    expect(inbox.rows.at(-1)!.obligationId).toBeNull();
    // The earlier bill is the same obligation and month, so it is unpaid and suggested.
    expect(items[0]!.suggestedBillIds).toEqual([bill.id]);
    expect(obligationId).toBeTruthy();
  });

  it('refuses a second confirmation and a different user', async () => {
    const { bill } = await phoneBill();
    await service.paste(A, TELEKOM_INVOICE);
    const id = inbox.rows[0]!.id;
    expect((await failure(service.confirm(B, id, [bill.id]))).getStatus()).toBe(404);
    await service.confirm(A, id, [bill.id]);
    expect((await failure(service.confirm(A, id, [bill.id]))).getStatus()).toBe(409);
  });

  it('needs exactly one bill for an invoice', async () => {
    const { bill } = await phoneBill();
    await service.paste(A, TELEKOM_INVOICE);
    const id = inbox.rows[0]!.id;
    expect((await failure(service.confirm(A, id, [bill.id, bill.id]))).getStatus()).toBe(400);
  });
});

describe('confirming a payment', () => {
  it('suggests the bill by invoice number and marks it paid on the day in the email', async () => {
    const { bill } = await phoneBill();
    await bills.update(A, bill.id, { invoiceRef: '100000000001' });
    await service.paste(A, TELEKOM_PAYMENT);
    const item = (await service.list(A)).items[0]!;
    expect(item.kind).toBe('payment');
    expect(item.suggestedBillIds).toEqual([bill.id]);
    await service.confirm(A, item.id, [bill.id]);
    const paid = (await bills.list(A, '2026-12')).bills.find((b) => b.id === bill.id)!;
    expect(paid.paidOn).toBe('2026-11-05');
  });
});

describe('ignore', () => {
  it('removes the email from the list and keeps it from coming back', async () => {
    await service.paste(A, TELEKOM_INVOICE);
    const after = await service.ignore(A, inbox.rows[0]!.id);
    expect(after.items).toHaveLength(0);
    expect(inbox.rows[0]!.status).toBe('ignored');
  });
});

describe('learning from what the person does', () => {
  const confirmOne = async (text: string, billId: string, trust = false) => {
    await service.paste(A, { ...TELEKOM_INVOICE, text });
    const id = inbox.rows.at(-1)!.id;
    await service.confirm(A, id, [billId], trust);
  };

  it('normalises the sender address', () => {
    expect(senderAddress('Telekom <E-Smetka@Telekom.MK>')).toBe('e-smetka@telekom.mk');
    expect(senderAddress('plain@x.test')).toBe('plain@x.test');
  });

  it('matches a sender without a customer number to the bill it was confirmed for before', async () => {
    const { bill } = await phoneBill();
    const noCustomer = (n: string) =>
      TELEKOM_INVOICE.text
        .replace('Код на претплатник:\n1.00000001\n', '')
        .replace('100000000001', n);
    await confirmOne(noCustomer('100000000001'), bill.id);
    await service.paste(A, { ...TELEKOM_INVOICE, text: noCustomer('100000000002') });
    expect((await service.list(A)).items[0]!.suggestedBillIds).toEqual([bill.id]);
  });

  it('hides a sender the person keeps ignoring, but not one they have applied', async () => {
    const mail = (n: number) => ({
      from: 'promo@shop.test',
      subject: 'Your bill',
      text: `Amount due: $${n}.00 Invoice number: P-${n}000`,
    });
    for (let n = 1; n <= 3; n += 1) {
      await service.paste(A, mail(n));
      await service.ignore(A, inbox.rows.at(-1)!.id);
    }
    await service.paste(A, mail(4));
    expect((await service.list(A)).items).toHaveLength(0);
    expect(inbox.rows.at(-1)!.status).toBe('ignored');
  });

  it('offers auto-apply after three confirmations, and applies a trusted sender on arrival', async () => {
    const { bill } = await phoneBill();
    const text = (n: number) => TELEKOM_INVOICE.text.replace('100000000001', `10000000000${n}`);
    await confirmOne(text(1), bill.id);
    await service.paste(A, { ...TELEKOM_INVOICE, text: text(2) });
    await service.ignore(A, inbox.rows.at(-1)!.id);
    expect((await service.list(A)).items).toHaveLength(0);
    // Two more confirmations for the same bill-month so the history reaches three.
    await confirmOne(text(3), bill.id);
    await service.paste(A, { ...TELEKOM_INVOICE, text: text(4) });
    expect((await service.list(A)).items[0]!.canTrust).toBe(false);
    await service.confirm(A, inbox.rows.at(-1)!.id, [bill.id]);
    await service.paste(A, { ...TELEKOM_INVOICE, text: text(5) });
    const offered = (await service.list(A)).items[0]!;
    expect(offered.canTrust).toBe(true);

    await service.confirm(A, offered.id, [bill.id], true);
    expect((await service.list(A)).trustedSenders).toEqual(['e-smetka@smetki.telekom.mk']);

    await service.paste(A, { ...TELEKOM_INVOICE, text: text(6) });
    expect((await service.list(A)).items).toHaveLength(0);
    expect(inbox.rows.at(-1)).toMatchObject({ status: 'applied', reference: '100000000006' });
  });

  it('can stop trusting a sender', async () => {
    await inbox.trust(A, 'e-smetka@smetki.telekom.mk');
    const after = await service.untrust(A, 'E-Smetka@smetki.telekom.mk');
    expect(after.trustedSenders).toEqual([]);
  });

  it("keeps one user's trust to themselves", async () => {
    await inbox.trust(A, 'e-smetka@smetki.telekom.mk');
    expect((await service.list(B)).trustedSenders).toEqual([]);
  });
});

describe('what an email does to the plan', () => {
  it('plans a new bill from an invoice that nobody planned', async () => {
    await service.paste(A, TELEKOM_INVOICE);
    const item = (await service.list(A)).items[0]!;
    expect(item.outcome).toBe('new_bill');
    await service.confirm(A, item.id);
    const bill = (await bills.list(A, '2026-12')).bills.find(
      (b) => b.invoiceRef === '100000000001',
    );
    expect(bill).toMatchObject({
      obligationName: 'Telekom',
      actualAmountMinor: 452_000,
      dueDate: '2026-12-21',
    });
    expect(inbox.rows[0]).toMatchObject({ status: 'applied' });
    expect(inbox.rows[0]!.obligationId).toBeTruthy();
  });

  const EVN = {
    from: 'efaktura@evnservice.mk',
    subject: 'Вашата фактура од EVN Home 1100000001',
    text: 'Вашата фактура за електрична енергија ФЕ-1100000001 за број на корисник 100000001, на износ од 3695.00 денари и со рок на плаќање до 08.12.2026.',
  };
  const planned = async (month: string, ref: string) =>
    (await bills.list(A, month)).bills.find((b) => b.invoiceRef === ref);

  it('names an EVN bill and puts it under Electricity, unpaid', async () => {
    await service.paste(A, EVN);
    const item = (await service.list(A)).items[0]!;
    expect(item).toMatchObject({ outcome: 'new_bill', name: 'EVN', dueDate: '2026-12-08' });
    await service.confirm(A, item.id);
    expect(await planned('2026-12', '1100000001')).toMatchObject({
      obligationName: 'EVN',
      categoryName: 'Electricity',
      amountMinor: 369_500,
      paidOn: null,
    });
  });

  it('plans the next invoice as its own bill while the last one is still unpaid', async () => {
    await service.paste(A, EVN);
    await service.confirm(A, (await service.list(A)).items[0]!.id);
    await service.paste(A, {
      ...EVN,
      text: EVN.text
        .replace('1100000001', '1100000002')
        .replace('3695.00', '4000.00')
        .replace('08.12.2026', '08.01.2027'),
    });
    const item = (await service.list(A)).items[0]!;
    expect(item.outcome).toBe('new_bill');
    await service.confirm(A, item.id);
    expect(await planned('2026-12', '1100000001')).toMatchObject({ amountMinor: 369_500 });
    expect(await planned('2027-01', '1100000002')).toMatchObject({ amountMinor: 400_000 });
  });

  it('asks only for the due date when the email does not say it', async () => {
    await inbox.trust(A, EVN.from);
    await service.paste(A, {
      ...EVN,
      text: EVN.text.replace(' и со рок на плаќање до 08.12.2026', ''),
    });
    const item = (await service.list(A)).items[0]!;
    expect(item).toMatchObject({ outcome: 'new_bill', dueDate: null });
    expect((await failure(service.confirm(A, item.id))).getStatus()).toBe(400);
    await service.confirm(A, item.id, [], false, { dueDate: '2026-12-15' });
    expect(await planned('2026-12', '1100000001')).toMatchObject({ dueDate: '2026-12-15' });
  });

  it('plans an invoice due far ahead, but never without asking', async () => {
    await inbox.trust(A, 'e-smetka@smetki.telekom.mk');
    await service.paste(A, {
      ...TELEKOM_INVOICE,
      text: TELEKOM_INVOICE.text.replace('21.12.2026', '21.04.2027'),
    });
    const item = (await service.list(A)).items[0]!;
    expect(item.outcome).toBe('new_bill');
    await service.confirm(A, item.id);
    expect(await planned('2027-04', '100000000001')).toMatchObject({ dueDate: '2027-04-21' });
  });

  it('marks the planned bill paid when the payment agrees with the plan', async () => {
    const { bill } = await phoneBill();
    await bills.update(A, bill.id, { invoiceRef: '100000000001', actualAmountMinor: 452_000 });
    await service.paste(A, TELEKOM_PAYMENT);
    const item = (await service.list(A)).items[0]!;
    expect(item).toMatchObject({ outcome: 'paid_match', plannedAmountMinor: 452_000 });
    await service.confirm(A, item.id);
    const paid = (await bills.list(A, '2026-12')).bills.find((b) => b.id === bill.id)!;
    expect(paid.paidOn).toBe('2026-11-05');
  });

  it('flags a payment that differs from the plan and pays what the email says', async () => {
    const { bill } = await phoneBill();
    await bills.update(A, bill.id, { invoiceRef: '100000000001' });
    await service.paste(A, TELEKOM_PAYMENT);
    const item = (await service.list(A)).items[0]!;
    expect(item).toMatchObject({ outcome: 'paid_differs', plannedAmountMinor: 400_000 });
    await service.confirm(A, item.id);
    const paid = (await bills.list(A, '2026-12')).bills.find((b) => b.id === bill.id)!;
    expect(paid).toMatchObject({ paidOn: '2026-11-05', amountMinor: 452_000 });
  });

  it('adds a payment with no planned bill as an expense', async () => {
    await service.paste(A, TELEKOM_PAYMENT);
    const item = (await service.list(A)).items[0]!;
    expect(item).toMatchObject({ outcome: 'add_expense', suggestedBillIds: [] });
    await service.confirm(A, item.id);
    expect(transactions.rows).toHaveLength(1);
    expect(transactions.rows[0]).toMatchObject({ amountMinor: 452_000, occurredOn: '2026-11-05' });
    expect(inbox.rows[0]).toMatchObject({ status: 'applied' });
  });

  it('applies a trusted sender on arrival, except a payment that differs from the plan', async () => {
    await inbox.trust(A, 'esmetka@telekom.mk');
    await service.paste(A, TELEKOM_PAYMENT);
    expect(transactions.rows).toHaveLength(1);
    expect((await service.list(A)).items).toHaveLength(0);

    const { bill } = await phoneBill();
    await bills.update(A, bill.id, { invoiceRef: '100000000009' });
    await service.paste(A, {
      ...TELEKOM_PAYMENT,
      text: TELEKOM_PAYMENT.text
        .replace('100000000001', '100000000009')
        .replace('05.11.2026', '06.11.2026'),
    });
    const waiting = (await service.list(A)).items;
    expect(waiting).toHaveLength(1);
    expect(waiting[0]!.outcome).toBe('paid_differs');
  });
});

describe('a bill in another currency', () => {
  const RECEIPT = {
    from: 'Anthropic, PBC <invoice+statements@mail.anthropic.com>',
    subject: 'Your receipt from Anthropic, PBC #1000-2000-3000',
    text: 'Receipt from Anthropic, PBC $20.00 Paid on November 7, 2026 with [Visa] Total $20.00 Amount paid $20.00',
  };

  it('converts a receipt at the rate of the day it was paid', async () => {
    await service.paste(A, RECEIPT);
    expect(rates.convert).toHaveBeenCalledWith(2_000, 'USD', 'MKD', '2026-11-07');
    const item = (await service.list(A)).items[0]!;
    expect(item).toMatchObject({
      name: 'Anthropic',
      outcome: 'add_expense',
      amountMinor: 114_989,
      foreign: { currency: 'USD', amountMinor: 2_000, rate: 57.4946, rateDay: '2026-11-07' },
    });
    await service.confirm(A, item.id);
    expect(transactions.rows[0]).toMatchObject({ amountMinor: 114_989, occurredOn: '2026-11-07' });
  });

  it("takes the person's own amount over the converted one", async () => {
    await service.paste(A, RECEIPT);
    const { id } = (await service.list(A)).items[0]!;
    await service.confirm(A, id, [], false, { amountMinor: 117_000 });
    expect(transactions.rows[0]).toMatchObject({ amountMinor: 117_000 });
  });

  it('leaves an amount in the own currency alone', async () => {
    await service.paste(B, RECEIPT);
    expect((await service.list(B)).items[0]).toMatchObject({ amountMinor: 2_000, foreign: null });
    expect(rates.convert).not.toHaveBeenCalled();
  });

  it('asks for the amount when there is no rate', async () => {
    rates.convert.mockResolvedValue(null);
    await service.paste(A, RECEIPT);
    const item = (await service.list(A)).items[0]!;
    expect(item).toMatchObject({
      outcome: 'add_expense',
      amountMinor: null,
      foreign: { currency: 'USD', amountMinor: 2_000, rate: null },
    });
    expect((await failure(service.confirm(A, item.id))).getStatus()).toBe(400);
    await service.confirm(A, item.id, [], false, { amountMinor: 116_000 });
    expect(transactions.rows[0]).toMatchObject({ amountMinor: 116_000 });
  });

  it('waits for the person even from a trusted sender, and is not filed twice', async () => {
    await inbox.trust(A, 'invoice+statements@mail.anthropic.com');
    await service.paste(A, RECEIPT);
    rates.convert.mockResolvedValue({ amountMinor: 115_500, rate: 57.75, rateDay: '2026-11-08' });
    expect(await service.paste(A, RECEIPT)).toEqual({ accepted: false });
    expect((await service.list(A)).items).toHaveLength(1);
    expect(transactions.rows).toHaveLength(0);
  });
});

describe('forwarding', () => {
  it('builds the address from the domain setting and reads the token back', () => {
    expect(addressFor('abc12345', ' Example.COM ')).toBe('bills-abc12345@example.com');
    expect(addressFor('abc12345', undefined)).toBeNull();
    expect(tokenFromAddress('PennyPeak <bills-abc12345@example.com>')).toBe('abc12345');
    expect(tokenFromAddress('someone@example.com')).toBeNull();
  });

  it('checks the webhook secret in a safe way', () => {
    const secret = 'a-long-enough-secret-value';
    expect(isInboundAuthorized(secret, secret)).toBe(true);
    expect(isInboundAuthorized('wrong', secret)).toBe(false);
    expect(isInboundAuthorized(undefined, secret)).toBe(false);
    expect(isInboundAuthorized('short', 'short')).toBe(false);
    expect(isInboundAuthorized(secret, undefined)).toBe(false);
  });

  it('files a forwarded email under the owner of the address', async () => {
    const token = await inbox.tokenFor(A);
    expect(await service.receive({ to: `bills-${token}@x.test`, ...TELEKOM_INVOICE })).toEqual({
      accepted: true,
    });
    expect(inbox.rows[0]).toMatchObject({ userId: A });
  });

  it('drops mail for an unknown address without saying so', async () => {
    expect(await service.receive({ to: 'bills-unknown0000@x.test', ...TELEKOM_INVOICE })).toEqual({
      accepted: false,
    });
    expect(inbox.rows).toHaveLength(0);
  });

  const GMAIL_CODE = {
    from: 'Gmail Team <forwarding-noreply@google.com>',
    subject: 'Gmail Forwarding Confirmation - Receive Mail from me@gmail.com (#123456789)',
    text: 'me@gmail.com has requested to automatically forward mail to your address.',
  };
  const send = async (mail: { from: string; subject: string; text?: string; html?: string }) =>
    service.receive({ to: `bills-${await inbox.tokenFor(A)}@x.test`, ...mail });

  beforeEach(() => {
    vi.stubEnv('INBOX_EMAIL_DOMAIN', 'bills.example.com');
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('RESEND_WEBHOOK_SECRET', 'whsec_test');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('shows the address only when the server can receive email', async () => {
    expect((await service.list(A)).address).toMatch(/^bills-tok\d+@bills\.example\.com$/);
    vi.stubEnv('RESEND_API_KEY', '');
    expect((await service.list(A)).address).toBeNull();
  });

  it("shows Gmail's newest code apart from the bills, until a bill arrives", async () => {
    await send(GMAIL_CODE);
    await send({ ...GMAIL_CODE, subject: GMAIL_CODE.subject.replace('123456789', '987654321') });
    const waiting = await service.list(A);
    expect(waiting.items).toEqual([]);
    expect(waiting.forwardingInUse).toBe(false);
    expect(waiting.confirmation).toMatchObject({
      provider: 'Gmail',
      code: '987654321',
      link: null,
    });

    await send(TELEKOM_INVOICE);
    const after = await service.list(A);
    expect(after.items).toHaveLength(1);
    expect(after).toMatchObject({ confirmation: null, forwardingInUse: true });
  });

  it('lets the person put the confirmation away', async () => {
    await send(GMAIL_CODE);
    const { confirmation } = await service.list(A);
    expect((await service.ignore(A, confirmation!.id)).confirmation).toBeNull();
  });

  it('gives a new address; the old one stops working', async () => {
    const old = await inbox.tokenFor(A);
    await send(TELEKOM_INVOICE);
    const after = await service.renewAddress(A);
    expect(after.address).not.toContain(old);
    expect(after.forwardingInUse).toBe(false);
    expect(after.items).toHaveLength(1);
    expect(await service.receive({ to: `bills-${old}@x.test`, ...TELEKOM_PAYMENT })).toEqual({
      accepted: false,
    });
  });

  it('reads a bill forwarded by hand as sent by the company, not by the person', async () => {
    await send({
      from: 'Me <me@yahoo.com>',
      subject: `Fw: ${TELEKOM_INVOICE.subject}`,
      text: `see below\n\n----- Forwarded Message -----\nFrom: Telekom <${TELEKOM_INVOICE.from}>\nTo: me@yahoo.com\nSent: Monday\nSubject: ${TELEKOM_INVOICE.subject}\n\n${TELEKOM_INVOICE.text}`,
    });
    expect((await service.list(A)).items[0]).toMatchObject({
      from: TELEKOM_INVOICE.from,
      sender: 'telekom',
      amountMinor: 452_000,
      reference: '100000000001',
    });
  });

  describe('bills that are a PDF', () => {
    const pdf = (name: string, fileName = name) => ({
      fileName,
      load: vi.fn(
        async () =>
          new Uint8Array(await readFile(new URL(`../testing/pdfs/${name}`, import.meta.url))),
      ),
    });
    const forward = async (subject: string, pdfs: ReturnType<typeof pdf>[], text = '') =>
      service.receive({
        to: `bills-${await inbox.tokenFor(A)}@x.test`,
        from: 'smetki@energija.example',
        subject,
        text,
        pdfs,
      });

    it('reads the amount, due date and number from the PDF', async () => {
      await forward('Декември', [pdf('invoice-mk.pdf')]);
      expect((await service.list(A)).items).toMatchObject([
        {
          from: 'smetki@energija.example',
          kind: 'invoice',
          amountMinor: 328_500,
          dueDate: '2026-12-28',
          reference: '2026-118842',
        },
      ]);
    });

    it('does not open the PDF when the email says it all', async () => {
      const file = pdf('invoice-en.pdf');
      await service.receive({
        to: `bills-${await inbox.tokenFor(A)}@x.test`,
        ...TELEKOM_INVOICE,
        pdfs: [file],
      });
      expect(file.load).not.toHaveBeenCalled();
    });

    it('shows a bill it cannot read, once, so that it is not missed', async () => {
      await forward('December', [pdf('scan.pdf')]);
      await forward('December', [pdf('scan.pdf')]);
      expect((await service.list(A)).items).toMatchObject([
        { kind: 'invoice', amountMinor: null, dueDate: null, outcome: 'review' },
      ]);
    });

    it('opens PDFs of a connected mailbox only when something says it is a bill', async () => {
      const mail = { from: 'x@firm.example', subject: 'Our contract', text: 'See attached.' };
      const contract = pdf('invoice-en.pdf', 'contract.pdf');
      expect(await service.store(A, { ...mail, pdfs: [contract] })).toBe(false);
      expect(contract.load).not.toHaveBeenCalled();
      expect(
        await service.store(A, { ...mail, pdfs: [pdf('invoice-en.pdf', 'Invoice 77.pdf')] }),
      ).toBe(true);
    });
  });
});

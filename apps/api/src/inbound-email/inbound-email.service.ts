import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ErrorCode,
  type ForwardingConfirmationResponse,
  type InboxItemResponse,
  type InboxOutcome,
  type InboxResponse,
  type PasteEmailData,
} from '@pennypeak/shared';
import {
  BILLS_REPOSITORY,
  type BillRecord,
  type BillsRepository,
} from '../bills/bills.repository.js';
import { BillsService } from '../bills/bills.service.js';
import {
  CATEGORIES_REPOSITORY,
  type CategoriesRepository,
} from '../categories/categories.repository.js';
import { ObligationsService } from '../obligations/obligations.service.js';
import { TransactionsService } from '../transactions/transactions.service.js';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import {
  emailCurrency,
  type EmailSender,
  looksLikeBillName,
  needsAttachment,
  readEmail,
  type ReadEmail,
  readWithAttachments,
  unwrapForwarded,
} from '@pennypeak/shared';
import { USERS_REPOSITORY, type UsersRepository } from '../users/users.repository.js';
import { ExchangeRates } from './exchange-rates.js';
import { type IncomingPdf, readPdfs } from './pdf-text.js';
import {
  type ForwardingConfirmation,
  readForwardingConfirmation,
} from './forwarding-confirmation.js';
import { receivingReady } from './resend.js';
import { htmlToText } from './html-text.js';
import {
  INBOX_REPOSITORY,
  type InboxEmailRecord,
  type InboxRepository,
  type NewInboxEmail,
} from './inbox.repository.js';

/** "bills-<token>@domain", also inside "Name <bills-<token>@domain>". */
const ADDRESS = /bills-([a-z0-9]{8,64})@/i;

/** "Telekom <E-Smetka@Telekom.mk>" to "e-smetka@telekom.mk": the part that stays the same from mail to mail. */
export function senderAddress(from: string): string {
  const inside =
    /<([^<>\s]+@[^<>\s]+)>/.exec(from)?.[1] ?? /([^\s<>"']+@[^\s<>"']+)/.exec(from)?.[1];
  return (inside ?? from).trim().toLowerCase().slice(0, 300);
}

/** Ignoring this many emails from an address that was never applied hides the rest of its mail. */
const IGNORED_BEFORE_HIDING = 3;
/** Applying this many emails from an address earns the offer to apply its mail automatically. */
const APPLIED_BEFORE_OFFER = 3;

export function tokenFromAddress(to: string): string | null {
  return ADDRESS.exec(to)?.[1]?.toLowerCase() ?? null;
}

/** The address a user forwards bills to, or null while no email domain is set up. */
export function addressFor(token: string, domain: string | undefined): string | null {
  const clean = domain?.trim().toLowerCase();
  return clean ? `bills-${token}@${clean}` : null;
}

/** The sender value of a stored email that asks to confirm forwarding; `reference` is its code or link. */
const CONFIRMATION_SENDER = 'forwarding';
/** Stored by an earlier version for Gmail's code. */
const OLD_CONFIRMATION_SENDER = 'gmail_forwarding';
const isConfirmation = (r: InboxEmailRecord) =>
  r.sender === CONFIRMATION_SENDER || r.sender === OLD_CONFIRMATION_SENDER;

const notFound = () => new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'No such email.');
const conflict = (message: string) =>
  new ApiException(HttpStatus.CONFLICT, ErrorCode.Conflict, message);
const invalid = (message: string) =>
  new ApiException(HttpStatus.BAD_REQUEST, ErrorCode.ValidationFailed, message, {
    billIds: message,
  });

/** Names for suppliers the reader knows by layout; any other sender is named from its address. */
const SENDER_LABELS: Partial<Record<EmailSender, string>> = {
  vodovod: 'Water',
  telekom: 'Telekom',
};
/** Suppliers whose address says less than their name, by the end of the domain. */
const SUPPLIER_DOMAINS: { domain: string; name: string }[] = [
  { domain: 'evnservice.mk', name: 'EVN' },
  { domain: 'evn.mk', name: 'EVN' },
];
/** The default category of the suppliers above, for their first bill. */
const SUPPLIER_CATEGORIES: Record<string, string> = {
  Water: 'Water',
  Telekom: 'Phone & internet',
  EVN: 'Electricity',
};
/** The category a new bill or expense gets when nothing is known about the sender. */
const DEFAULT_CATEGORY = 'Miscellaneous';

/** "e-smetka@telekom.mk" to "Telekom"; used as the name of a bill that was never planned. */
export function billNameFor(email: { sender: string; fromAddress: string }): string {
  const known = SENDER_LABELS[email.sender as EmailSender];
  if (known) return known;
  const domain = (email.fromAddress.split('@')[1] ?? '').toLowerCase();
  const supplier = SUPPLIER_DOMAINS.find(
    (s) => domain === s.domain || domain.endsWith(`.${s.domain}`),
  );
  if (supplier) return supplier.name;
  const parts = domain.split('.').filter(Boolean);
  const label = parts.length > 1 ? parts[parts.length - 2]! : (parts[0] ?? 'Bill');
  return (label.charAt(0).toUpperCase() + label.slice(1)).slice(0, 60);
}

/** What the person will see, and what confirming does. `billIds` are the planned bills it belongs to. */
interface Plan {
  outcome: InboxOutcome;
  billIds: string[];
  /** Payments: what the matched plan says it costs. */
  plannedMinor: number | null;
}

const planned = (r: BillRecord): number => r.actualAmountMinor ?? r.expectedAmountMinor;

@Injectable()
export class InboundEmailService {
  private readonly log = new Logger(InboundEmailService.name);

  constructor(
    @Inject(INBOX_REPOSITORY) private readonly inbox: InboxRepository,
    @Inject(BILLS_REPOSITORY) private readonly billRecords: BillsRepository,
    @Inject(CATEGORIES_REPOSITORY) private readonly categories: CategoriesRepository,
    private readonly bills: BillsService,
    private readonly obligations: ObligationsService,
    private readonly transactions: TransactionsService,
    private readonly clock: Clock,
    @Inject(USERS_REPOSITORY) private readonly users: UsersRepository,
    private readonly rates: ExchangeRates,
  ) {}

  /** The forwarding address of a user; null until the server is set up to receive email. */
  async address(userId: string): Promise<string | null> {
    if (!process.env.INBOX_EMAIL_DOMAIN || !receivingReady(process.env)) return null;
    return addressFor(await this.inbox.tokenFor(userId), process.env.INBOX_EMAIL_DOMAIN);
  }

  /**
   * An email arrived from the email service. Whose it is comes from the secret in the address it was
   * sent to; mail for an unknown address is dropped without an error, so nobody can probe addresses.
   */
  async receive(input: {
    to: string;
    from: string;
    subject: string;
    text?: string;
    html?: string;
    pdfs?: IncomingPdf[];
  }) {
    const token = tokenFromAddress(input.to);
    const userId = token ? await this.inbox.findUserIdByToken(token) : null;
    if (!userId) {
      this.log.warn('Email for an unknown address dropped');
      return { accepted: false };
    }
    const from = senderAddress(input.from);
    const text = readableText(input);
    // An email the person forwarded by hand says "forwarded" too; it is never the provider asking.
    const byHand = unwrapForwarded({ from, subject: input.subject, text }).from !== from;
    const confirmation = byHand
      ? null
      : readForwardingConfirmation({ from, subject: input.subject, text, html: input.html });
    // A bill can mention forwarding too, so an email with an amount to pay is never a confirmation.
    if (confirmation && readEmail({ ...input, text }).amountMinor === null) {
      await this.keepConfirmation(userId, from, confirmation);
      return { accepted: true };
    }
    const accepted = await this.store(userId, input, { sentOnPurpose: true });
    if (accepted) {
      // A bill came through, so forwarding works and there is nothing left to confirm.
      await this.inbox.markAddressUsed(userId);
      await this.dropConfirmations(userId);
    }
    return { accepted };
  }

  /** An email pasted in by hand, for the signed-in user. */
  async paste(userId: string, input: PasteEmailData): Promise<{ accepted: boolean }> {
    return { accepted: await this.store(userId, input) };
  }

  /**
   * Reads an email and keeps it for review (or applies it at once when the sender is trusted).
   * Used by pasting and by the mailbox sync. Mail that is not about a bill is dropped: `false`.
   *
   * When the email does not say enough, its PDFs are read. From a connected mailbox, which holds all
   * of a person's mail, only those of an email that looks like a bill are opened; mail sent to the
   * bills address (`sentOnPurpose`) was meant for us.
   */
  async store(
    userId: string,
    input: { from: string; subject: string; text?: string; html?: string; pdfs?: IncomingPdf[] },
    { sentOnPurpose = false } = {},
  ): Promise<boolean> {
    // Forwarded by hand: the bill is the email inside, and the company that sent it is the sender.
    const original = unwrapForwarded({
      from: input.from,
      subject: input.subject,
      text: readableText(input),
    });
    const said = readEmail(original);
    const billLike = said.kind !== 'unknown' || looksLikeBillName(original.subject);
    const pdfs = needsAttachment(said)
      ? (input.pdfs ?? []).filter((p) => sentOnPurpose || billLike || looksLikeBillName(p.fileName))
      : [];
    const { read: attached, unreadable } = await readPdfs(pdfs);
    let kept = false;
    for (const read of readWithAttachments(said, attached)) {
      // A bill we cannot read (a scan, a password) is still shown, so that it is not missed.
      const seen =
        read.kind === 'unknown' && unreadable > 0 ? { ...read, kind: 'invoice' as const } : read;
      if (await this.keep(userId, original, seen)) kept = true;
    }
    return kept;
  }

  /** Files one bill or payment. */
  private async keep(
    userId: string,
    original: { from: string; subject: string },
    read: ReadEmail,
  ): Promise<boolean> {
    // Mail that is not about a bill is not worth the person's attention.
    if (read.kind === 'unknown' && read.amountMinor === null) return false;
    const email: NewInboxEmail = {
      fromAddress: senderAddress(original.from),
      subject: original.subject.slice(0, 300),
      kind: read.kind,
      sender: read.sender,
      ...(await this.inOwnCurrency(userId, read)),
      dueDate: read.dueDate,
      paidOn: read.paidOn,
      reference: read.reference,
      customerRef: read.customerRef,
      hasInterest: read.hasInterest,
      paidItems: read.paid,
    };
    if (await this.inbox.existsSame(userId, email)) return false;
    const record = await this.inbox.create(userId, email);

    const history = await this.inbox.senderHistory(userId, email.fromAddress);
    if (history.applied === 0 && history.ignored >= IGNORED_BEFORE_HIDING) {
      // The person keeps ignoring this sender: keep the mail, but out of the way.
      await this.inbox.finish(userId, record.id, 'ignored', null);
      return true;
    }
    await this.applyIfTrusted(userId, record);
    return true;
  }

  /**
   * The amount in the person's own currency. A receipt is converted at the rate of the day it was
   * paid, an invoice at the rate of the day it arrived. Without a rate the person is asked.
   */
  private async inOwnCurrency(
    userId: string,
    read: ReadEmail,
  ): Promise<Pick<NewInboxEmail, 'amountMinor' | 'foreign'>> {
    const { amountMinor } = read;
    const own = (await this.users.findById(userId))?.baseCurrency;
    const currency = own && emailCurrency(read.currency, own);
    if (amountMinor === null || !currency || currency === own)
      return { amountMinor, foreign: null };
    const today = this.clock.now().toISOString().slice(0, 10);
    const day = read.kind === 'payment' && read.paidOn && read.paidOn < today ? read.paidOn : today;
    const converted = await this.rates.convert(amountMinor, currency, own, day);
    return {
      amountMinor: converted?.amountMinor ?? null,
      foreign: {
        currency,
        amountMinor,
        rate: converted?.rate ?? null,
        rateDay: converted?.rateDay ?? null,
      },
    };
  }

  /** Keeps what a provider sent to confirm forwarding. Only the newest one counts. */
  private async keepConfirmation(
    userId: string,
    from: string,
    { provider, code, link }: ForwardingConfirmation,
  ): Promise<void> {
    await this.dropConfirmations(userId);
    await this.inbox.create(userId, {
      fromAddress: from,
      subject: provider,
      kind: 'unknown',
      sender: CONFIRMATION_SENDER,
      amountMinor: null,
      foreign: null,
      dueDate: null,
      paidOn: null,
      reference: code ?? link,
      customerRef: null,
      hasInterest: false,
      paidItems: [],
    });
  }

  private async dropConfirmations(userId: string): Promise<void> {
    for (const record of await this.inbox.listPending(userId)) {
      if (isConfirmation(record)) await this.inbox.finish(userId, record.id, 'ignored', null);
    }
  }

  /** A new address, for when the old one got into the wrong hands. The old one stops working at once. */
  async renewAddress(userId: string): Promise<InboxResponse> {
    await this.inbox.renewToken(userId);
    await this.dropConfirmations(userId);
    return this.list(userId);
  }

  /**
   * A trusted sender's email whose outcome is clear is applied now. A payment whose amount differs
   * from the plan, and anything unclear, waits for the person.
   */
  private async applyIfTrusted(userId: string, record: InboxEmailRecord): Promise<void> {
    const trusted = await this.inbox.listTrusted(userId);
    if (!trusted.includes(record.fromAddress)) return;
    // A converted amount is close, not exact: the bank uses its own rate.
    if (record.foreign) return;
    const plan = await this.plan(userId, record, await this.billRecords.listUnpaid(userId));
    if (plan.outcome === 'review' || plan.outcome === 'paid_differs') return;
    // Without a due date, or with one far ahead (it may be misread), the person has a look first.
    if (plan.outcome === 'new_bill' && !(record.dueDate && this.isSoon(record.dueDate))) return;
    try {
      await this.apply(userId, record, plan);
    } catch (error) {
      // Leave it for the person to look at.
      this.log.warn(
        `Automatic apply failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  async list(userId: string): Promise<InboxResponse> {
    const [records, unpaid, trusted, address, forwardingInUse] = await Promise.all([
      this.inbox.listPending(userId),
      this.billRecords.listUnpaid(userId),
      this.inbox.listTrusted(userId),
      this.address(userId),
      this.inbox.addressUsed(userId),
    ]);
    const items: InboxItemResponse[] = [];
    for (const record of records) {
      if (isConfirmation(record)) continue;
      const plan = await this.plan(userId, record, unpaid);
      const canTrust =
        plan.outcome !== 'review' &&
        !record.foreign &&
        !trusted.includes(record.fromAddress) &&
        (await this.inbox.senderHistory(userId, record.fromAddress)).applied >=
          APPLIED_BEFORE_OFFER;
      items.push(toItem(record, plan, canTrust));
    }
    const waiting = records.find(isConfirmation);
    return {
      items,
      address,
      forwardingInUse,
      confirmation: address && waiting ? toConfirmation(waiting) : null,
      trustedSenders: trusted,
    };
  }

  /** The unpaid bills of the obligation this sender was applied to before, soonest first. */
  private async knownBills(
    userId: string,
    email: InboxEmailRecord,
    unpaid: BillRecord[],
  ): Promise<BillRecord[]> {
    const obligationId = await this.inbox.knownObligation(
      userId,
      email.sender,
      email.customerRef,
      email.fromAddress,
    );
    return obligationId ? unpaid.filter((b) => b.obligationId === obligationId) : [];
  }

  /** Decides what an email means for the person's plan. Reads only; nothing is changed. */
  private async plan(userId: string, email: InboxEmailRecord, unpaid: BillRecord[]): Promise<Plan> {
    const review: Plan = { outcome: 'review', billIds: [], plannedMinor: null };
    // An amount without a rate is known all the same: the person says what it is in their currency.
    const noAmount = email.amountMinor === null && !email.foreign;
    if (email.kind === 'invoice') {
      if (noAmount) return review;
      const byRef = email.reference ? unpaid.find((b) => b.invoiceRef === email.reference) : null;
      if (byRef) return { outcome: 'update_bill', billIds: [byRef.id], plannedMinor: null };
      const mine = await this.knownBills(userId, email, unpaid);
      const month = email.dueDate?.slice(0, 7);
      // A bill of another month that already has its own invoice is still to be paid by itself.
      const same = mine.find((b) => b.period === month) ?? mine.find((b) => !b.invoiceRef);
      if (same) return { outcome: 'update_bill', billIds: [same.id], plannedMinor: null };
      // Nobody planned it: an invoice is something still to be paid, so it goes into the plan.
      return { outcome: 'new_bill', billIds: [], plannedMinor: null };
    }
    if (email.kind === 'payment') {
      if (noAmount) return review;
      const refs = new Set(email.paidItems.map((p) => p.reference));
      let matched = unpaid.filter((b) => b.invoiceRef && refs.has(b.invoiceRef));
      if (matched.length === 0) {
        // No invoice number to go by: the same sender's bill for the amount paid, else its oldest.
        const mine = await this.knownBills(userId, email, unpaid);
        const one = mine.find((b) => planned(b) === email.amountMinor) ?? mine[0];
        matched = one ? [one] : [];
      }
      if (matched.length === 0) return { outcome: 'add_expense', billIds: [], plannedMinor: null };
      const plannedMinor = matched.reduce((sum, b) => sum + planned(b), 0);
      return {
        outcome: plannedMinor === email.amountMinor ? 'paid_match' : 'paid_differs',
        billIds: matched.map((b) => b.id),
        plannedMinor,
      };
    }
    return review;
  }

  /** Due next month or earlier. */
  private isSoon(day: string): boolean {
    return day.slice(0, 7) <= this.nextMonth();
  }

  private nextMonth(): string {
    const now = this.clock.now();
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    return next.toISOString().slice(0, 7);
  }

  /**
   * The person confirmed the email. With bills chosen, an invoice fills in the amount of that one
   * bill and a payment pays those bills. Without, PennyPeak does what the email says (see `Plan`).
   * `said` is what the person added: when a new bill is due if the email did not say it, and the
   * amount in their own currency if the email is in another one.
   */
  async confirm(
    userId: string,
    id: string,
    billIds: string[] = [],
    trustSender = false,
    said: { dueDate?: string; amountMinor?: number } = {},
  ): Promise<InboxResponse> {
    const found = await this.inbox.find(userId, id);
    if (!found) throw notFound();
    const email = {
      ...found,
      dueDate: found.dueDate ?? said.dueDate ?? null,
      amountMinor: (found.foreign && said.amountMinor) || found.amountMinor,
    };
    if (email.status !== 'pending') throw conflict('This email was already handled.');
    let plan: Plan;
    if (billIds.length > 0) {
      if (email.kind === 'invoice' && billIds.length !== 1) {
        throw invalid('An invoice belongs to exactly one bill.');
      }
      const outcome = email.kind === 'invoice' ? 'update_bill' : 'paid_match';
      plan = { outcome, billIds, plannedMinor: null };
    } else {
      plan = await this.plan(userId, email, await this.billRecords.listUnpaid(userId));
    }
    await this.apply(userId, email, plan);
    if (trustSender) await this.inbox.trust(userId, email.fromAddress);
    return this.list(userId);
  }

  /** Does what the plan says, then marks the email applied. */
  private async apply(userId: string, email: InboxEmailRecord, plan: Plan): Promise<void> {
    if (email.foreign && email.amountMinor === null) throw invalid('Enter the amount.');
    let obligationId: string | null = null;
    switch (plan.outcome) {
      case 'update_bill': {
        if (plan.billIds.length !== 1) throw invalid('An invoice belongs to exactly one bill.');
        if (email.amountMinor === null) throw invalid('No amount was found in this email.');
        const bill = await this.bills.update(userId, plan.billIds[0]!, {
          actualAmountMinor: email.amountMinor,
          ...(email.reference && { invoiceRef: email.reference }),
        });
        obligationId = bill.obligationId;
        break;
      }
      case 'new_bill':
        obligationId = await this.planNewBill(userId, email);
        break;
      case 'paid_match':
      case 'paid_differs':
        await this.payBills(userId, email, plan.billIds);
        break;
      case 'add_expense':
        await this.addExpense(userId, email);
        break;
      default:
        throw invalid('Not enough was read from this email. Choose the bill it belongs to.');
    }
    if (!(await this.inbox.finish(userId, email.id, 'applied', obligationId))) {
      throw conflict('This email was already handled.');
    }
  }

  /** An invoice nobody planned: a one-time bill for the month it is due, filled in from the email. */
  private async planNewBill(userId: string, email: InboxEmailRecord): Promise<string> {
    if (email.amountMinor === null || !email.dueDate) {
      throw invalid('No amount or due date was found in this email.');
    }
    const month = email.dueDate.slice(0, 7);
    const obligation = await this.obligations.create(userId, {
      recurrence: 'monthly',
      name: billNameFor(email),
      payee: billNameFor(email),
      categoryId: await this.categoryFor(userId, email),
      expectedAmountMinor: email.amountMinor,
      dueDay: Number(email.dueDate.slice(8, 10)),
      startMonth: month,
      endMonth: month,
    });
    await this.bills.createFor(userId, obligation.id, month);
    const [bill] = await this.billRecords.listForObligation(userId, obligation.id);
    if (!bill) throw conflict('The bill could not be planned.');
    await this.bills.update(userId, bill.id, {
      actualAmountMinor: email.amountMinor,
      ...(email.reference && { invoiceRef: email.reference }),
    });
    return obligation.id;
  }

  /** Marks the bills paid on the day in the email, for what the email says was paid. */
  private async payBills(
    userId: string,
    email: InboxEmailRecord,
    billIds: string[],
  ): Promise<void> {
    const paidOn = email.paidOn ?? this.clock.now().toISOString().slice(0, 10);
    if (billIds.length === 1 && email.amountMinor !== null) {
      await this.bills.pay(userId, billIds[0]!, { paidOn, amountMinor: email.amountMinor });
    } else {
      await this.bills.payMany(userId, { billIds, paidOn });
    }
  }

  /** A payment nobody planned is just an expense, in the category of this sender's bills. */
  private async addExpense(userId: string, email: InboxEmailRecord): Promise<void> {
    if (email.amountMinor === null) throw invalid('No amount was found in this email.');
    const today = this.clock.now().toISOString().slice(0, 10);
    const day = email.paidOn && email.paidOn <= today ? email.paidOn : today;
    await this.transactions.createExpense(userId, {
      categoryId: await this.categoryFor(userId, email),
      amountMinor: email.amountMinor,
      occurredOn: day,
      note: billNameFor(email),
    });
  }

  /** The category of this sender's earlier bills; else the supplier's own; else "Miscellaneous"; else the first one there is. */
  private async categoryFor(userId: string, email: InboxEmailRecord): Promise<string> {
    const obligationId = await this.inbox.knownObligation(
      userId,
      email.sender,
      email.customerRef,
      email.fromAddress,
    );
    if (obligationId) {
      const [bill] = await this.billRecords.listForObligation(userId, obligationId);
      if (bill) return bill.categoryId;
    }
    const all = (await this.categories.list(userId, false)).groups.flatMap((g) => g.categories);
    const named = (name: string | undefined) =>
      all.find((c) => c.name.toLowerCase() === name?.toLowerCase());
    const fallback =
      named(SUPPLIER_CATEGORIES[billNameFor(email)]) ?? named(DEFAULT_CATEGORY) ?? all[0];
    if (!fallback) throw invalid('Create a category first.');
    return fallback.id;
  }

  /** Drops the emails still waiting for review (used when a mailbox is disconnected with its data). */
  discardPending(userId: string): Promise<void> {
    return this.inbox.deletePending(userId);
  }

  async untrust(userId: string, from: string): Promise<InboxResponse> {
    await this.inbox.untrust(userId, senderAddress(from));
    return this.list(userId);
  }

  async ignore(userId: string, id: string): Promise<InboxResponse> {
    const email = await this.inbox.find(userId, id);
    if (!email) throw notFound();
    await this.inbox.finish(userId, id, 'ignored', null);
    return this.list(userId);
  }
}

/** The text to read: the plain part, else the HTML part turned into text. */
function readableText(input: { text?: string; html?: string }): string {
  if (input.text?.trim()) return input.text;
  return input.html ? htmlToText(input.html) : '';
}

function toConfirmation(record: InboxEmailRecord): ForwardingConfirmationResponse {
  const isLink = record.reference?.startsWith('https://') ?? false;
  return {
    id: record.id,
    provider: record.sender === OLD_CONFIRMATION_SENDER ? 'Gmail' : record.subject,
    code: isLink ? null : record.reference,
    link: isLink ? record.reference : null,
  };
}

function toItem(record: InboxEmailRecord, plan: Plan, canTrust: boolean): InboxItemResponse {
  return {
    id: record.id,
    receivedAt: record.receivedAt,
    from: record.fromAddress,
    name: billNameFor(record),
    subject: record.subject,
    kind: record.kind,
    sender: record.sender,
    amountMinor: record.amountMinor,
    foreign: record.foreign,
    dueDate: record.dueDate,
    paidOn: record.paidOn,
    reference: record.reference,
    hasInterest: record.hasInterest,
    paidItems: record.paidItems,
    suggestedBillIds: plan.billIds,
    outcome: plan.outcome,
    plannedAmountMinor: plan.plannedMinor,
    canTrust,
  };
}

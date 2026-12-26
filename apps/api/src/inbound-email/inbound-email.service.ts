import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { shiftMonth } from '@pennypeak/finance-engine';
import {
  type AutomaticItemResponse,
  ErrorCode,
  type ForwardingConfirmationResponse,
  type InboxItemResponse,
  type InboxOutcome,
  type InboxResponse,
  type ObligationResponse,
  type EmailAiResult,
  type PasteEmailData,
  type ReadWithAiResponse,
  UNDO_DAYS,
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
import {
  OBLIGATIONS_REPOSITORY,
  type ObligationsRepository,
} from '../obligations/obligations.repository.js';
import { ObligationsService } from '../obligations/obligations.service.js';
import { BillNotifier } from '../push/bill-notifier.js';
import { TransactionsService } from '../transactions/transactions.service.js';
import { EmailBillAi } from '../ai/email-bill-ai.js';
import type { EmailText } from '../ai/email-bill-text.js';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import {
  BILL_TYPE_CATEGORY,
  type BillType,
  billTypeOf,
  BILLS_EVERY_MONTH,
  emailCurrency,
  type EmailSender,
  looksLikeBillName,
  needsAttachment,
  readEmail,
  type ReadEmail,
  type ReaderPlace,
  readWithAttachments,
  unwrapForwarded,
} from '@pennypeak/shared';
import { USERS_REPOSITORY, type UsersRepository } from '../users/users.repository.js';
import { ExchangeRates } from '../rates/exchange-rates.js';
import { type IncomingPdf, readPdfs } from './pdf-text.js';
import {
  type ForwardingConfirmation,
  readForwardingConfirmation,
} from './forwarding-confirmation.js';
import { fetchReceivedEmail, ReceivedEmailGone, receivingReady } from './resend.js';
import { htmlToText } from './html-text.js';
import {
  INBOX_REPOSITORY,
  type EntryBefore,
  type InboxEmailRecord,
  type InboxRepository,
  type InboxUndo,
  type NewInboxEmail,
  type ReadFields,
} from './inbox.repository.js';

/** "bills-<token>@domain", also inside "Name <bills-<token>@domain>". */
const ADDRESS = /bills-([a-z0-9]{8,64})@/i;

/** "Telekom <E-Smetka@Telekom.mk>" to "e-smetka@telekom.mk": the part that stays the same from mail to mail. */
export function senderAddress(from: string): string {
  const inside =
    /<([^<>\s]+@[^<>\s]+)>/.exec(from)?.[1] ?? /([^\s<>"']+@[^\s<>"']+)/.exec(from)?.[1];
  return (inside ?? from).trim().toLowerCase().slice(0, 300);
}

/** The email service deletes mail after 30 days; a day less, to be safe. */
const SOURCE_KEPT_MS = 29 * 86_400_000;

/** Ignoring this many emails from an address that was never applied hides the rest of its mail. */
const IGNORED_BEFORE_HIDING = 3;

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
/** The category a new bill or expense gets when nothing is known about the sender. */
const DEFAULT_CATEGORY = 'Miscellaneous';

/** Endings under which companies register their own name: "co.uk", "com.au", "or.jp". */
const SHARED_ENDING = /^(?:co|com|net|org|gov|gob|gouv|gub|ac|edu|or|ne|go|ltd|plc)\.[a-z]{2}$/;

/** What the bill is for; emails stored before this was kept are judged by sender and subject. */
const typeOf = (email: InboxEmailRecord): BillType | null =>
  email.billType ?? billTypeOf({ from: email.fromAddress, subject: email.subject, text: '' });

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
  // "thames.co.uk" is Thames, not Co.
  const ending =
    parts.length > 2 && SHARED_ENDING.test(`${parts[parts.length - 2]}.${parts[parts.length - 1]}`)
      ? 2
      : 1;
  const label = parts[parts.length - 1 - ending] ?? parts[0] ?? 'Bill';
  return (label.charAt(0).toUpperCase() + label.slice(1)).slice(0, 60);
}

/** What the person will see, and what confirming does. `billIds` are the planned bills it belongs to. */
interface Plan {
  outcome: InboxOutcome;
  billIds: string[];
  /** Payments: what the matched plan says it costs. */
  plannedMinor: number | null;
}

const entryOf = (o: ObligationResponse): EntryBefore => ({
  startMonth: o.startMonth,
  endMonth: o.endMonth,
  dueDay: o.dueDay,
  expectedAmountMinor: o.expectedAmountMinor,
});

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
    @Inject(OBLIGATIONS_REPOSITORY) private readonly entries: ObligationsRepository,
    private readonly notifier: BillNotifier,
    private readonly ai: EmailBillAi,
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
    /** The email service's id of the email. */
    sourceId?: string;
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
    // Delivered a second time, because the first answer took too long.
    if (input.sourceId && (await this.inbox.hasSource(userId, input.sourceId))) {
      return { accepted: true };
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
    const accepted = await this.store(userId, input, {
      sentOnPurpose: true,
      sourceId: input.sourceId,
    });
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
    { sentOnPurpose = false, sourceId }: { sentOnPurpose?: boolean; sourceId?: string } = {},
  ): Promise<boolean> {
    // Forwarded by hand: the bill is the email inside, and the company that sent it is the sender.
    const original = unwrapForwarded({
      from: input.from,
      subject: input.subject,
      text: readableText(input),
    });
    const place = await this.placeOf(userId);
    const said = readEmail(original, place);
    const billLike = said.kind !== 'unknown' || looksLikeBillName(original.subject);
    const pdfs = needsAttachment(said)
      ? (input.pdfs ?? []).filter((p) => sentOnPurpose || billLike || looksLikeBillName(p.fileName))
      : [];
    const { read: attached, unreadable } = await readPdfs(pdfs);
    let kept = false;
    const reads = readWithAttachments(said, attached, place);
    for (const read of reads) {
      // A bill we cannot read (a scan, a password) is still shown, so that it is not missed.
      // So is anything the person sent here on purpose: they say what it costs, or ignore it.
      const seen =
        read.kind === 'unknown' && (unreadable > 0 || sentOnPurpose)
          ? { ...read, kind: 'invoice' as const }
          : read;
      const email: NewInboxEmail = {
        fromAddress: senderAddress(original.from),
        subject: original.subject.slice(0, 300),
        ...(await this.fieldsOf(place, seen)),
        sourceId: sourceId ?? null,
        // With several bills in one email it is not clear which one AI would be asked about.
        unread:
          sentOnPurpose &&
          reads.length === 1 &&
          (read.kind === 'unknown' || read.amountMinor === null),
      };
      const pdfTexts = attached.map((pdf) => pdf.text);
      if (await this.keep(userId, email, { ...original, pdfs: pdfTexts }, place, sentOnPurpose)) {
        kept = true;
      }
    }
    return kept;
  }

  /** Files one bill or payment. `notify` when it arrived while the person was not looking. */
  private async keep(
    userId: string,
    email: NewInboxEmail,
    original: EmailText,
    place: ReaderPlace,
    notify: boolean,
  ): Promise<boolean> {
    // Mail that is not about a bill is not worth the person's attention.
    if (email.kind === 'unknown' && email.amountMinor === null && !email.foreign) return false;
    if (await this.inbox.existsSame(userId, email)) return false;
    let record = await this.inbox.create(userId, email);

    const history = await this.inbox.senderHistory(userId, email.fromAddress);
    if (history.applied === 0 && history.ignored >= IGNORED_BEFORE_HIDING) {
      // The person keeps ignoring this sender: keep the mail, but out of the way.
      await this.inbox.finish(userId, record.id, 'ignored', null);
      return true;
    }
    if (email.unread && (await this.users.findById(userId))?.aiEmailBillsAt) {
      const result = await this.askAi(userId, record, original, place);
      if (result === 'same') return true;
      record = (await this.inbox.find(userId, record.id)) ?? record;
    }
    const undo = await this.applyIfTrusted(userId, record);
    if (notify) {
      await this.notifier.billArrived(userId, {
        did: undo?.did ?? null,
        payment: record.kind === 'payment',
        name: billNameFor(record),
        amountMinor: record.amountMinor,
        dueDate: record.dueDate,
      });
    }
    return true;
  }

  private async fieldsOf(place: ReaderPlace, read: ReadEmail): Promise<ReadFields> {
    return {
      kind: read.kind,
      sender: read.sender,
      ...(await this.inOwnCurrency(place, read)),
      dueDate: read.dueDate,
      ...this.paidDay(read),
      billType: read.billType,
      reference: read.reference,
      customerRef: read.customerRef,
      hasInterest: read.hasInterest,
      paidItems: read.paid,
    };
  }

  /** Asks AI to read an email that is already filed, and files its answer. Never throws. */
  private async askAi(
    userId: string,
    record: InboxEmailRecord,
    original: EmailText,
    place: ReaderPlace,
  ): Promise<EmailAiResult> {
    try {
      const answer = await this.ai.read(userId, original, place);
      if (answer.result === 'nothing') await this.inbox.saveAiAnswer(userId, record.id, null);
      if (answer.result !== 'read') return answer.result;
      const read = await this.fieldsOf(place, answer.read);
      if (await this.inbox.existsSame(userId, { ...record, ...read }, record.id)) {
        await this.inbox.finish(userId, record.id, 'ignored', null);
        return 'same';
      }
      await this.inbox.saveAiAnswer(userId, record.id, read);
      return 'read';
    } catch (error) {
      this.log.warn(`AI reading failed: ${error instanceof Error ? error.message : 'unknown'}`);
      return 'failed';
    }
  }

  /** AI can be asked: PennyPeak could not read it, and the email can still be fetched. */
  private aiOffer(record: InboxEmailRecord): boolean {
    return (
      this.ai.available &&
      Boolean(process.env.RESEND_API_KEY) &&
      record.unread &&
      record.ai === null &&
      record.sourceId !== null &&
      Date.parse(record.receivedAt) > this.clock.now().getTime() - SOURCE_KEPT_MS
    );
  }

  /**
   * The person asks AI to read an email. Its text was not kept, so it is fetched again from the
   * email service.
   */
  async readWithAi(userId: string, id: string): Promise<ReadWithAiResponse> {
    const record = await this.inbox.find(userId, id);
    if (!record) throw notFound();
    if (record.status !== 'pending' || !this.aiOffer(record)) {
      throw conflict('This email cannot be read with AI.');
    }
    if (!(await this.users.findById(userId))?.aiEmailBillsAt) {
      throw conflict('Turn on AI reading first.');
    }
    const result = await this.fetchAndAsk(userId, record);
    return { ...(await this.list(userId)), result };
  }

  private async fetchAndAsk(userId: string, record: InboxEmailRecord): Promise<EmailAiResult> {
    let original: EmailText;
    try {
      const email = await fetchReceivedEmail(record.sourceId!, process.env.RESEND_API_KEY!);
      const { read } = await readPdfs(email.pdfs);
      original = {
        ...unwrapForwarded({ ...email, text: readableText(email) }),
        pdfs: read.map((pdf) => pdf.text),
      };
    } catch (error) {
      if (error instanceof ReceivedEmailGone) {
        await this.inbox.saveAiAnswer(userId, record.id, null);
        return 'gone';
      }
      this.log.warn(`Email not fetched: ${error instanceof Error ? error.message : 'unknown'}`);
      return 'failed';
    }
    return this.askAi(userId, record, original, await this.placeOf(userId));
  }

  /** Where the person lives and their currency: what a bill leaves unsaid is read by these. */
  private async placeOf(userId: string): Promise<ReaderPlace> {
    const user = await this.users.findById(userId);
    return { country: user?.country ?? null, currency: user?.baseCurrency ?? null };
  }

  /** The day a payment was made, and what is left to ask. Nobody has paid on a day still to come. */
  private paidDay(read: ReadEmail): Pick<NewInboxEmail, 'paidOn' | 'dayOptions'> {
    if (read.kind !== 'payment') return { paidOn: read.paidOn, dayOptions: read.dueOptions };
    // A day further on in the world may have started already.
    const latest = new Date(this.clock.now().getTime() + 14 * 3_600_000).toISOString().slice(0, 10);
    const possible = read.paidOptions.filter((day) => day <= latest);
    if (possible.length === 1) return { paidOn: possible[0]!, dayOptions: [] };
    return { paidOn: read.paidOn, dayOptions: possible };
  }

  /**
   * The amount in the person's own currency. A receipt is converted at the rate of the day it was
   * paid, an invoice at the rate of the day it arrived. Without a rate the person is asked.
   */
  private async inOwnCurrency(
    { country, currency: own }: ReaderPlace,
    read: ReadEmail,
  ): Promise<Pick<NewInboxEmail, 'amountMinor' | 'foreign'>> {
    const { amountMinor } = read;
    const currency = own && emailCurrency(read.currency, own, country);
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
      dayOptions: [],
      billType: null,
      reference: code ?? link,
      customerRef: null,
      hasInterest: false,
      paidItems: [],
      sourceId: null,
      unread: false,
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
  private async applyIfTrusted(
    userId: string,
    record: InboxEmailRecord,
  ): Promise<InboxUndo | null> {
    const trusted = await this.inbox.listTrusted(userId);
    if (!trusted.includes(record.fromAddress)) return null;
    // AI can be wrong: the person always checks what it read.
    if (record.ai === 'read') return null;
    // A converted amount is close, not exact: the bank uses its own rate.
    if (record.foreign) return null;
    // Something is left for the person to say.
    if (record.amountMinor === null || record.dayOptions.length > 0) return null;
    const plan = await this.plan(userId, record, await this.billRecords.listUnpaid(userId));
    if (plan.outcome === 'review' || plan.outcome === 'paid_differs') return null;
    // Without a due date, or with one far ahead (it may be misread), the person has a look first.
    if (plan.outcome === 'new_bill' && !(record.dueDate && this.isSoon(record.dueDate)))
      return null;
    try {
      const everyMonth = this.everyMonth(record, await this.knownEntry(userId, record));
      return await this.apply(userId, record, plan, everyMonth, true);
    } catch (error) {
      // Leave it for the person to look at.
      this.log.warn(
        `Automatic apply failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return null;
    }
  }

  async list(userId: string): Promise<InboxResponse> {
    const [records, unpaid, trusted, address, forwardingInUse, automatic] = await Promise.all([
      this.inbox.listPending(userId),
      this.billRecords.listUnpaid(userId),
      this.inbox.listTrusted(userId),
      this.address(userId),
      this.inbox.addressUsed(userId),
      this.inbox.listAutomatic(
        userId,
        new Date(this.clock.now().getTime() - UNDO_DAYS * 86_400_000),
      ),
    ]);
    const items: InboxItemResponse[] = [];
    for (const record of records) {
      if (isConfirmation(record)) continue;
      const plan = await this.plan(userId, record, unpaid);
      const canTrust =
        plan.outcome !== 'review' &&
        record.amountMinor !== null &&
        !record.foreign &&
        record.ai !== 'read' &&
        !trusted.includes(record.fromAddress);
      const everyMonth =
        plan.outcome === 'new_bill' &&
        this.everyMonth(record, await this.knownEntry(userId, record));
      items.push({
        ...toItem(record, plan, canTrust, everyMonth),
        aiOffer: this.aiOffer(record),
      });
    }
    const waiting = records.find(isConfirmation);
    return {
      items,
      address,
      forwardingInUse,
      confirmation: address && waiting ? toConfirmation(waiting) : null,
      automatic: automatic.map(toAutomatic),
      trustedSenders: trusted,
    };
  }

  /** The entry in use that this sender's last invoice went to. */
  private async knownEntry(
    userId: string,
    email: InboxEmailRecord,
  ): Promise<ObligationResponse | null> {
    const id = await this.inbox.knownObligation(
      userId,
      email.sender,
      email.customerRef,
      email.fromAddress,
    );
    return id ? this.entries.find(userId, id) : null;
  }

  /** Whether a new bill is thought to come every month: as the last time, else by the supplier. */
  private everyMonth(email: InboxEmailRecord, known: ObligationResponse | null): boolean {
    if (known?.fromInvoices) return known.endMonth === null;
    const type = typeOf(email);
    return type !== null && BILLS_EVERY_MONTH.has(type);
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
    if (email.kind === 'invoice') {
      const byRef = email.reference ? unpaid.find((b) => b.invoiceRef === email.reference) : null;
      if (byRef) return { outcome: 'update_bill', billIds: [byRef.id], plannedMinor: null };
      const mine = await this.knownBills(userId, email, unpaid);
      const month = email.dueDate?.slice(0, 7);
      // A bill of another month that already has its own invoice is still to be paid by itself.
      // One kept up to date by invoices has a bill for every month, so the month has to agree.
      const same =
        mine.find((b) => b.period === month) ??
        mine.find((b) => !b.invoiceRef && !(b.fromInvoices && month));
      if (same) return { outcome: 'update_bill', billIds: [same.id], plannedMinor: null };
      // Nobody planned it: an invoice is something still to be paid, so it goes into the plan.
      return { outcome: 'new_bill', billIds: [], plannedMinor: null };
    }
    if (email.kind === 'payment') {
      // An amount without a rate is known all the same: the person says what it is in their currency.
      if (email.amountMinor === null && !email.foreign) return review;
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

  private thisMonth(): string {
    return this.clock.now().toISOString().slice(0, 7);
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
   * amount in their own currency if the email is in another one, and whether it comes every month.
   */
  async confirm(
    userId: string,
    id: string,
    billIds: string[] = [],
    trustSender = false,
    said: { dueDate?: string; paidOn?: string; amountMinor?: number; everyMonth?: boolean } = {},
  ): Promise<InboxResponse> {
    const found = await this.inbox.find(userId, id);
    if (!found) throw notFound();
    const byAi = found.ai === 'read';
    const email = {
      ...found,
      // What AI read can be corrected; what the email itself says cannot.
      dueDate: (byAi && said.dueDate) || (found.dueDate ?? said.dueDate ?? null),
      paidOn: (byAi && said.paidOn) || (found.paidOn ?? said.paidOn ?? null),
      amountMinor:
        ((byAi || found.foreign || found.amountMinor === null) && said.amountMinor) ||
        found.amountMinor,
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
    const everyMonth =
      said.everyMonth ?? this.everyMonth(email, await this.knownEntry(userId, email));
    await this.apply(userId, email, plan, everyMonth);
    if (trustSender) await this.inbox.trust(userId, email.fromAddress);
    return this.list(userId);
  }

  /**
   * Does what the plan says, then marks the email applied. Returns what it takes to undo it, which
   * is kept only when it was done without asking.
   */
  private async apply(
    userId: string,
    email: InboxEmailRecord,
    plan: Plan,
    everyMonth: boolean,
    automatic = false,
  ): Promise<InboxUndo> {
    if (email.amountMinor === null && (email.foreign || email.kind === 'invoice'))
      throw invalid('Enter the amount.');
    let undo: InboxUndo;
    switch (plan.outcome) {
      case 'update_bill':
        undo = await this.updateBill(userId, email, plan.billIds);
        break;
      case 'new_bill':
        undo = await this.planNewBill(userId, email, everyMonth);
        break;
      case 'paid_match':
      case 'paid_differs':
        await this.payBills(userId, email, plan.billIds);
        undo = { did: 'paid', billIds: plan.billIds };
        break;
      case 'add_expense':
        undo = { did: 'expense', transactionId: await this.addExpense(userId, email) };
        break;
      default:
        throw invalid('Not enough was read from this email. Choose the bill it belongs to.');
    }
    const obligationId = 'obligationId' in undo ? undo.obligationId : null;
    const done = await this.inbox.finish(
      userId,
      email.id,
      'applied',
      obligationId,
      automatic ? undo : undefined,
    );
    if (!done) throw conflict('This email was already handled.');
    return undo;
  }

  /** An invoice fills in the planned bill it belongs to. */
  private async updateBill(
    userId: string,
    email: InboxEmailRecord,
    billIds: string[],
  ): Promise<InboxUndo> {
    if (billIds.length !== 1) throw invalid('An invoice belongs to exactly one bill.');
    if (email.amountMinor === null) throw invalid('No amount was found in this email.');
    const before = await this.billRecords.find(userId, billIds[0]!);
    if (!before) throw invalid('Choose the bill it belongs to.');
    await this.bills.update(userId, before.id, {
      actualAmountMinor: email.amountMinor,
      ...(email.reference && { invoiceRef: email.reference }),
      ...(email.dueDate?.startsWith(before.period) && { dueDate: email.dueDate }),
    });
    const entry = await this.entries.find(userId, before.obligationId);
    // An invoice that comes late says nothing about the months ahead.
    const latest = before.period >= this.thisMonth();
    return {
      did: 'updated',
      obligationId: before.obligationId,
      billId: before.id,
      month: before.period,
      bill: {
        actualAmountMinor: before.actualAmountMinor,
        invoiceRef: before.invoiceRef,
        dueDate: before.dueDate,
      },
      entry:
        entry?.fromInvoices && latest
          ? await this.keepEntryUpToDate(userId, entry, email, before.period)
          : null,
    };
  }

  /**
   * An invoice nobody planned: a bill for the month it is due, filled in from the email. It joins the
   * entry of this company when there is one, so that a company has one line among the recurring bills.
   */
  private async planNewBill(
    userId: string,
    email: InboxEmailRecord,
    everyMonth: boolean,
  ): Promise<InboxUndo> {
    if (email.amountMinor === null || !email.dueDate) {
      throw invalid('No amount or due date was found in this email.');
    }
    const month = email.dueDate.slice(0, 7);
    const known = await this.knownEntry(userId, email);
    const taken =
      known !== null &&
      (await this.billRecords.listForObligation(userId, known.id)).some((b) => b.period === month);
    let obligationId: string;
    let entry: EntryBefore | null = null;
    if (known && !taken && this.canJoin(known, month, everyMonth)) {
      obligationId = known.id;
      entry = known.fromInvoices
        ? await this.keepEntryUpToDate(userId, known, email, month, everyMonth ? null : month)
        : entryOf(known);
    } else {
      const made = await this.obligations.create(
        userId,
        {
          recurrence: 'monthly',
          name: billNameFor(email),
          payee: billNameFor(email),
          categoryId: await this.categoryFor(userId, email),
          expectedAmountMinor: email.amountMinor,
          dueDay: Number(email.dueDate.slice(8, 10)),
          startMonth: month,
          // A second invoice for the same month is a bill of its own.
          endMonth: everyMonth && !taken ? null : month,
        },
        { fromInvoices: true },
      );
      obligationId = made.id;
    }
    await this.bills.createFor(userId, obligationId, month);
    const bill = (await this.billRecords.listForObligation(userId, obligationId)).find(
      (b) => b.period === month,
    );
    if (!bill) throw conflict('The bill could not be planned.');
    await this.bills.update(userId, bill.id, {
      actualAmountMinor: email.amountMinor,
      dueDate: email.dueDate,
      ...(email.reference && { invoiceRef: email.reference }),
    });
    return { did: 'planned', obligationId, billId: bill.id, month, entry };
  }

  /** Whether a bill for this month can be one of the entry's own. */
  private canJoin(entry: ObligationResponse, month: string, everyMonth: boolean): boolean {
    if (entry.kind !== 'bill' || entry.recurrence !== 'monthly') return false;
    if (entry.endMonth === null) return month >= entry.startMonth;
    // A one-time bill of a company that turns out to bill every month goes on from here.
    return entry.fromInvoices && everyMonth && month > entry.endMonth;
  }

  /** The latest invoice says what the next ones are likely to cost, and when. Returns the old terms. */
  private async keepEntryUpToDate(
    userId: string,
    entry: ObligationResponse,
    email: InboxEmailRecord,
    month: string,
    endMonth = entry.endMonth,
  ): Promise<EntryBefore> {
    const amountMinor = email.amountMinor!;
    await this.entries.update(userId, entry.id, {
      expectedAmountMinor: amountMinor,
      ...(email.dueDate && { dueDay: Number(email.dueDate.slice(8, 10)) }),
      // Going on after a pause: the months between had no bill.
      ...(entry.endMonth !== null && entry.endMonth < month && { startMonth: month }),
      endMonth,
    });
    await this.billRecords.setUnpaidExpectedAmounts(
      userId,
      entry.id,
      shiftMonth(month, 1),
      () => amountMinor,
    );
    return entryOf(entry);
  }

  /**
   * Takes back what an email did without asking and puts the email up for review. A bill that was
   * paid since is left alone: its payment is undone first.
   */
  async undo(userId: string, id: string): Promise<InboxResponse> {
    const email = await this.inbox.find(userId, id);
    if (!email) throw notFound();
    const { undo } = email;
    if (!undo || email.status !== 'applied') throw conflict('This cannot be undone.');
    switch (undo.did) {
      case 'planned':
        await this.undoPlanned(userId, undo);
        break;
      case 'updated': {
        await this.unpaidOrGone(userId, undo.billId);
        if (await this.billRecords.find(userId, undo.billId)) {
          await this.bills.update(userId, undo.billId, undo.bill);
        }
        await this.restoreEntry(userId, undo.obligationId, undo.entry, undo.month);
        break;
      }
      case 'paid':
        for (const billId of undo.billIds) {
          // Undone by hand already: nothing left to do for that one.
          if ((await this.billRecords.find(userId, billId))?.paid) {
            await this.bills.undoPayment(userId, billId);
          }
        }
        break;
      case 'expense':
        await this.transactions.deleteExpense(userId, undo.transactionId).catch((error) => {
          // Deleted by hand already.
          if (!(error instanceof ApiException && error.getStatus() === 404)) throw error;
        });
    }
    if (!(await this.inbox.reopen(userId, id))) throw conflict('This cannot be undone.');
    return this.list(userId);
  }

  private async undoPlanned(
    userId: string,
    { obligationId, billId, month, entry }: Extract<InboxUndo, { did: 'planned' }>,
  ): Promise<void> {
    await this.unpaidOrGone(userId, billId);
    if (!(await this.entries.find(userId, obligationId))) return;
    // From this month on: the later ones were only estimates, and come back with the entry.
    await this.billRecords.deleteUnpaidFromMonth(userId, obligationId, month);
    const left = await this.billRecords.listForObligation(userId, obligationId);
    if (entry === null && left.length === 0) await this.entries.remove(userId, obligationId);
    else await this.restoreEntry(userId, obligationId, entry, month);
  }

  private async restoreEntry(
    userId: string,
    obligationId: string,
    entry: EntryBefore | null,
    month: string,
  ): Promise<void> {
    if (!entry || !(await this.entries.find(userId, obligationId))) return;
    await this.entries.update(userId, obligationId, entry);
    await this.billRecords.setUnpaidExpectedAmounts(
      userId,
      obligationId,
      shiftMonth(month, 1),
      () => entry.expectedAmountMinor,
    );
  }

  private async unpaidOrGone(userId: string, billId: string): Promise<void> {
    if ((await this.billRecords.find(userId, billId))?.paid) {
      throw conflict('This bill is paid. Undo the payment first.');
    }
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
  private async addExpense(userId: string, email: InboxEmailRecord): Promise<string> {
    if (email.amountMinor === null) throw invalid('No amount was found in this email.');
    const today = this.clock.now().toISOString().slice(0, 10);
    const day = email.paidOn && email.paidOn <= today ? email.paidOn : today;
    const { id } = await this.transactions.createExpense(userId, {
      categoryId: await this.categoryFor(userId, email),
      amountMinor: email.amountMinor,
      occurredOn: day,
      note: billNameFor(email),
    });
    return id;
  }

  /** The category of this sender's earlier bills; else the one for this type of bill; else "Miscellaneous"; else the first one there is. */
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
    const type = typeOf(email);
    const fallback =
      named(type ? BILL_TYPE_CATEGORY[type] : undefined) ?? named(DEFAULT_CATEGORY) ?? all[0];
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

function toAutomatic(record: InboxEmailRecord): AutomaticItemResponse {
  const did = record.undo!.did;
  return {
    id: record.id,
    name: billNameFor(record),
    amountMinor: record.amountMinor,
    did,
    day: did === 'planned' || did === 'updated' ? record.dueDate : record.paidOn,
  };
}

function toItem(
  record: InboxEmailRecord,
  plan: Plan,
  canTrust: boolean,
  everyMonth: boolean,
): Omit<InboxItemResponse, 'aiOffer'> {
  return {
    id: record.id,
    readByAi: record.ai === 'read',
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
    dayOptions: record.dayOptions,
    reference: record.reference,
    hasInterest: record.hasInterest,
    paidItems: record.paidItems,
    suggestedBillIds: plan.billIds,
    outcome: plan.outcome,
    plannedAmountMinor: plan.plannedMinor,
    canTrust,
    everyMonth,
  };
}

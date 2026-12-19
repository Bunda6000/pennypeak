import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ErrorCode,
  type InboxItemResponse,
  type InboxResponse,
  type PasteEmailData,
} from '@pennypeak/shared';
import {
  BILLS_REPOSITORY,
  type BillRecord,
  type BillsRepository,
} from '../bills/bills.repository.js';
import { BillsService } from '../bills/bills.service.js';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { readEmail } from '@pennypeak/shared';
import { htmlToText } from './html-text.js';
import {
  INBOX_REPOSITORY,
  type InboxEmailRecord,
  type InboxRepository,
  type NewInboxEmail,
} from './inbox.repository.js';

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

const notFound = () => new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'No such email.');
const conflict = (message: string) =>
  new ApiException(HttpStatus.CONFLICT, ErrorCode.Conflict, message);
const invalid = (message: string) =>
  new ApiException(HttpStatus.BAD_REQUEST, ErrorCode.ValidationFailed, message, {
    billIds: message,
  });

@Injectable()
export class InboundEmailService {
  private readonly log = new Logger(InboundEmailService.name);

  constructor(
    @Inject(INBOX_REPOSITORY) private readonly inbox: InboxRepository,
    @Inject(BILLS_REPOSITORY) private readonly billRecords: BillsRepository,
    private readonly bills: BillsService,
    private readonly clock: Clock,
  ) {}

  /** An email pasted in by hand, for the signed-in user. */
  async paste(userId: string, input: PasteEmailData): Promise<{ accepted: boolean }> {
    return { accepted: await this.store(userId, input) };
  }

  private async store(
    userId: string,
    input: { from: string; subject: string; text?: string; html?: string },
  ): Promise<boolean> {
    const text = input.text?.trim() ? input.text : input.html ? htmlToText(input.html) : '';
    const read = readEmail({ from: input.from, subject: input.subject, text });
    // Mail that is not about a bill is not worth the person's attention.
    if (read.kind === 'unknown' && read.amountMinor === null) return false;
    const email: NewInboxEmail = {
      fromAddress: senderAddress(input.from),
      subject: input.subject.slice(0, 300),
      kind: read.kind,
      sender: read.sender,
      amountMinor: read.amountMinor,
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

  /** A trusted sender's email with one clear match is applied now; anything unclear waits for review. */
  private async applyIfTrusted(userId: string, record: InboxEmailRecord): Promise<void> {
    const trusted = await this.inbox.listTrusted(userId);
    if (!trusted.includes(record.fromAddress)) return;
    const suggested = await this.suggest(userId, record, await this.billRecords.listUnpaid(userId));
    const sure =
      (record.kind === 'invoice' && record.amountMinor !== null && suggested.length === 1) ||
      (record.kind === 'payment' &&
        suggested.length > 0 &&
        suggested.length === record.paidItems.length);
    if (!sure) return;
    try {
      await this.apply(userId, record, suggested);
    } catch (error) {
      // Leave it for the person to look at.
      this.log.warn(
        `Automatic apply failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  async list(userId: string): Promise<InboxResponse> {
    const [records, unpaid, trusted] = await Promise.all([
      this.inbox.listPending(userId),
      this.billRecords.listUnpaid(userId),
      this.inbox.listTrusted(userId),
    ]);
    const items: InboxItemResponse[] = [];
    for (const record of records) {
      const suggested = await this.suggest(userId, record, unpaid);
      const canTrust =
        suggested.length > 0 &&
        !trusted.includes(record.fromAddress) &&
        (await this.inbox.senderHistory(userId, record.fromAddress)).applied >=
          APPLIED_BEFORE_OFFER;
      items.push(toItem(record, suggested, canTrust));
    }
    return { items, trustedSenders: trusted };
  }

  /** Unpaid bills an email probably belongs to: by invoice number first, then by a sender seen before. */
  private async suggest(
    userId: string,
    email: InboxEmailRecord,
    unpaid: BillRecord[],
  ): Promise<string[]> {
    if (email.kind === 'payment') {
      const refs = new Set(email.paidItems.map((p) => p.reference));
      return unpaid.filter((b) => b.invoiceRef && refs.has(b.invoiceRef)).map((b) => b.id);
    }
    if (email.kind !== 'invoice') return [];
    if (email.reference) {
      const same = unpaid.find((b) => b.invoiceRef === email.reference);
      if (same) return [same.id];
    }
    const obligationId = await this.inbox.knownObligation(
      userId,
      email.sender,
      email.customerRef,
      email.fromAddress,
    );
    if (!obligationId) return [];
    const mine = unpaid.filter((b) => b.obligationId === obligationId);
    const month = email.dueDate?.slice(0, 7);
    const best = mine.find((b) => b.period === month) ?? mine[0];
    return best ? [best.id] : [];
  }

  /**
   * The person confirmed the email belongs to these bills. An invoice fills in the bill's real amount
   * and invoice number; a payment confirmation marks the bills paid on the day the email says.
   */
  async confirm(
    userId: string,
    id: string,
    billIds: string[],
    trustSender = false,
  ): Promise<InboxResponse> {
    const email = await this.inbox.find(userId, id);
    if (!email) throw notFound();
    if (email.status !== 'pending') throw conflict('This email was already handled.');
    await this.apply(userId, email, billIds);
    if (trustSender) await this.inbox.trust(userId, email.fromAddress);
    return this.list(userId);
  }

  /** Does what the email says to the chosen bills, then marks the email applied. */
  private async apply(userId: string, email: InboxEmailRecord, billIds: string[]): Promise<void> {
    let obligationId: string | null = null;
    if (email.kind === 'invoice') {
      if (billIds.length !== 1) throw invalid('An invoice belongs to exactly one bill.');
      if (email.amountMinor === null) throw invalid('No amount was found in this email.');
      const bill = await this.bills.update(userId, billIds[0]!, {
        actualAmountMinor: email.amountMinor,
        ...(email.reference && { invoiceRef: email.reference }),
      });
      obligationId = bill.obligationId;
    } else if (email.kind === 'payment') {
      const paidOn = email.paidOn ?? this.clock.now().toISOString().slice(0, 10);
      await this.bills.payMany(userId, { billIds, paidOn });
    } else {
      throw invalid('This email is not an invoice or a payment.');
    }
    if (!(await this.inbox.finish(userId, email.id, 'applied', obligationId))) {
      throw conflict('This email was already handled.');
    }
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

function toItem(
  record: InboxEmailRecord,
  suggestedBillIds: string[],
  canTrust: boolean,
): InboxItemResponse {
  return {
    id: record.id,
    receivedAt: record.receivedAt,
    from: record.fromAddress,
    subject: record.subject,
    kind: record.kind,
    sender: record.sender,
    amountMinor: record.amountMinor,
    dueDate: record.dueDate,
    paidOn: record.paidOn,
    reference: record.reference,
    hasInterest: record.hasInterest,
    paidItems: record.paidItems,
    suggestedBillIds,
    canTrust,
  };
}

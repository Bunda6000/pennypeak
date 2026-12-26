import type { BillType, ForeignAmount, PaidItem } from '@pennypeak/shared';

export const INBOX_REPOSITORY = Symbol('INBOX_REPOSITORY');

export type InboxStatus = 'pending' | 'applied' | 'ignored';

/** What was read from one email. The text of the email is not kept. */
export interface NewInboxEmail {
  fromAddress: string;
  subject: string;
  kind: 'invoice' | 'payment' | 'unknown';
  sender: string;
  /** In the person's own currency. */
  amountMinor: number | null;
  /** What the email said, when that is another currency. */
  foreign: ForeignAmount | null;
  /** "YYYY-MM-DD". */
  dueDate: string | null;
  paidOn: string | null;
  /** The two days it could be, for an invoice the due date and for a payment the day paid. */
  dayOptions: string[];
  billType: BillType | null;
  reference: string | null;
  customerRef: string | null;
  hasInterest: boolean;
  paidItems: PaidItem[];
  /** The email service's id; null for pasted mail and mailboxes. */
  sourceId: string | null;
  /** PennyPeak could not read it by itself. */
  unread: boolean;
}

/** What was read, as far as AI can change it. */
export type ReadFields = Omit<NewInboxEmail, 'fromAddress' | 'subject' | 'sourceId' | 'unread'>;

/** What an obligation was before an invoice changed it. */
export interface EntryBefore {
  startMonth: string;
  endMonth: string | null;
  dueDay: number;
  expectedAmountMinor: number;
}

/** What it takes to put back what an email did. */
export type InboxUndo =
  | {
      did: 'planned';
      obligationId: string;
      billId: string;
      month: string;
      /** The state before, or null when the obligation was made for this bill. */
      entry: EntryBefore | null;
    }
  | {
      did: 'updated';
      obligationId: string;
      billId: string;
      month: string;
      bill: { actualAmountMinor: number | null; invoiceRef: string | null; dueDate: string };
      entry: EntryBefore | null;
    }
  | { did: 'paid'; billIds: string[] }
  | { did: 'expense'; transactionId: string };

export interface InboxEmailRecord extends NewInboxEmail {
  id: string;
  /** ISO timestamp. */
  receivedAt: string;
  status: InboxStatus;
  /** What AI made of it; null when it was not asked. */
  ai: 'read' | 'nothing' | null;
  obligationId: string | null;
  /** Set when it was applied without asking. */
  undo: InboxUndo | null;
}

/** Every method takes the owner's id and only touches that user's rows (docs/adr/006-user-data-isolation.md). */
export interface InboxRepository {
  /** The secret part of the user's forwarding address; made the first time it is asked for. */
  tokenFor(userId: string): Promise<string>;

  /** Gives the user a new token. The old address stops working, and counts as not used yet. */
  renewToken(userId: string): Promise<string>;

  /** True once a bill has arrived at the user's current address. */
  addressUsed(userId: string): Promise<boolean>;
  markAddressUsed(userId: string): Promise<void>;

  /** Whose address the token is, or null. The one lookup that starts from the secret in an address. */
  findUserIdByToken(token: string): Promise<string | null>;

  create(userId: string, email: NewInboxEmail): Promise<InboxEmailRecord>;

  /** The same email already waiting or handled (same kind, number and amount), so the same email twice adds nothing. */
  existsSame(userId: string, email: NewInboxEmail, exceptId?: string): Promise<boolean>;

  /** True when this very email was filed before: the email service can deliver it twice. */
  hasSource(userId: string, sourceId: string): Promise<boolean>;

  /** Files AI's answer on a pending email; without `read` there was nothing it could tell. */
  saveAiAnswer(userId: string, id: string, read: ReadFields | null): Promise<void>;

  /** Emails still waiting, newest first. */
  listPending(userId: string): Promise<InboxEmailRecord[]>;

  find(userId: string, id: string): Promise<InboxEmailRecord | null>;

  /**
   * Marks a pending email applied or ignored. False when it is not pending any more (handled a moment
   * ago, or not the user's), so a double tap cannot apply it twice.
   */
  finish(
    userId: string,
    id: string,
    status: 'applied' | 'ignored',
    obligationId: string | null,
    /** Given when it was applied without asking, so that it can be undone. */
    undo?: InboxUndo,
  ): Promise<boolean>;

  /** Emails applied without asking since then, newest first. */
  listAutomatic(userId: string, since: Date): Promise<InboxEmailRecord[]>;

  /** Puts an email that was applied without asking back for review. False when it is not one. */
  reopen(userId: string, id: string): Promise<boolean>;

  /**
   * The obligation the user last confirmed an email for: from this sender and customer number when
   * there is one, else from the same sender address.
   */
  knownObligation(
    userId: string,
    sender: string,
    customerRef: string | null,
    fromAddress: string,
  ): Promise<string | null>;

  /** How many emails from this address the user applied and ignored, to learn what they care about. */
  senderHistory(userId: string, fromAddress: string): Promise<{ applied: number; ignored: number }>;

  /** Removes every email still waiting for review (not applied or ignored ones). */
  deletePending(userId: string): Promise<void>;

  listTrusted(userId: string): Promise<string[]>;
  trust(userId: string, fromAddress: string): Promise<void>;
  untrust(userId: string, fromAddress: string): Promise<void>;
}

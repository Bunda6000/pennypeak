import type { MailboxProvider, MailboxStatus } from '@pennypeak/shared';

export const MAILBOX_REPOSITORY = Symbol('MAILBOX_REPOSITORY');

export interface MailboxRecord {
  id: string;
  userId: string;
  provider: MailboxProvider;
  email: string;
  refreshTokenEnc: string;
  status: MailboxStatus;
  syncedUntil: Date;
  lastSyncedAt: Date | null;
  createdAt: Date;
}

export interface NewMailbox {
  provider: MailboxProvider;
  email: string;
  refreshTokenEnc: string;
  /** Mail from this time on is read (the look-back chosen at connect time). */
  syncedUntil: Date;
}

/** Every method takes the owner's id and only touches that user's row (docs/adr/006-user-data-isolation.md). */
export interface MailboxRepository {
  find(userId: string): Promise<MailboxRecord | null>;
  /** Connecting again replaces the earlier connection. */
  save(userId: string, mailbox: NewMailbox): Promise<MailboxRecord>;
  setStatus(userId: string, status: MailboxStatus): Promise<void>;
  /** Stores a rotated refresh token. */
  setToken(userId: string, refreshTokenEnc: string): Promise<void>;
  markSynced(userId: string, syncedUntil: Date, at: Date): Promise<void>;
  remove(userId: string): Promise<void>;
  /** Users whose mailbox should be checked now. */
  listActiveUserIds(): Promise<string[]>;
}

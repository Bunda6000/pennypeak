import { z } from 'zod';

export const MAILBOX_PROVIDERS = ['outlook', 'gmail'] as const;
export type MailboxProvider = (typeof MAILBOX_PROVIDERS)[number];

/** `active`: being read. `paused`: the person stopped it. `expired`: the provider needs a new sign-in. */
export type MailboxStatus = 'active' | 'paused' | 'expired';

export interface MailboxConnectionResponse {
  provider: MailboxProvider;
  /** The mailbox address that was connected. */
  email: string;
  status: MailboxStatus;
  /** ISO time of the last successful check; null before the first one. */
  lastSyncedAt: string | null;
  connectedAt: string;
}

export interface MailboxResponse {
  /** Which providers this server can connect (the operator set them up). */
  available: MailboxProvider[];
  connection: MailboxConnectionResponse | null;
}

export interface MailboxStartResponse {
  /** The provider's own sign-in page; the person approves read access there. */
  url: string;
}

export interface MailboxSyncResponse {
  /** Bill-related emails found in this check, not counting ones already known. */
  added: number;
}

export const updateMailboxSchema = z.object({ status: z.enum(['active', 'paused']) });
export type UpdateMailboxData = z.infer<typeof updateMailboxSchema>;

/** `purge`: also drop the emails still waiting for review that came from this mailbox. */
export const disconnectMailboxSchema = z.object({ purge: z.boolean().default(false) });
export type DisconnectMailboxData = z.infer<typeof disconnectMailboxSchema>;

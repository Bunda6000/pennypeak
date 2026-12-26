import type { MailboxProvider } from '@pennypeak/shared';
import type { IncomingPdf } from '../inbound-email/pdf-text.js';

export const MAIL_PROVIDERS = Symbol('MAIL_PROVIDERS');

export interface MailMessage {
  from: string;
  subject: string;
  text: string;
  /** PDFs that came with it; not downloaded yet. */
  pdfs: IncomingPdf[];
  receivedAt: Date;
}

/** The provider refused the saved sign-in: the person removed access or it expired. */
export class MailAccessRevoked extends Error {}

/** One mailbox provider. It reads mail; it never changes, moves or deletes any. */
export interface MailProvider {
  readonly id: MailboxProvider;
  /** False when the operator has not set up the provider's app (client id and secret). */
  configured(): boolean;
  authorizeUrl(state: string): string;
  exchange(code: string): Promise<{ refreshToken: string; email: string }>;
  /**
   * Messages received after `since`, oldest first, at most `limit`. Also returns the refresh token to
   * keep, which the provider may have rotated.
   */
  fetchSince(
    refreshToken: string,
    since: Date,
    limit: number,
  ): Promise<{ messages: MailMessage[]; refreshToken: string }>;
}

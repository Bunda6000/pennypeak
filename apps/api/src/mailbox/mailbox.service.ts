import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ErrorCode,
  type MailboxProvider,
  type MailboxResponse,
  type MailboxStartResponse,
  type MailboxStatus,
  type MailboxSyncResponse,
} from '@pennypeak/shared';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { InboundEmailService } from '../inbound-email/inbound-email.service.js';
import { MAIL_PROVIDERS, MailAccessRevoked, type MailProvider } from './mail-provider.js';
import { MAILBOX_REPOSITORY, type MailboxRepository } from './mailbox.repository.js';
import { TokenCipher } from './token-cipher.js';

export const TOKEN_CIPHER = Symbol('TOKEN_CIPHER');

const STATE_MINUTES = 10;
const DAY_MS = 86_400_000;
/** Emails read per check; a larger backlog is read over the next checks. */
const BATCH = 100;
/** New mail can reach the mailbox a little after its timestamp; re-reading this much is harmless. */
const OVERLAP_MS = 5 * 60_000;

export interface MailboxJobResult {
  mailboxes: number;
  added: number;
  failed: number;
}

@Injectable()
export class MailboxService {
  private readonly log = new Logger(MailboxService.name);

  constructor(
    @Inject(MAILBOX_REPOSITORY) private readonly repo: MailboxRepository,
    @Inject(MAIL_PROVIDERS) private readonly providers: MailProvider[],
    @Inject(TOKEN_CIPHER) private readonly cipher: TokenCipher | null,
    private readonly emails: InboundEmailService,
    private readonly clock: Clock,
  ) {}

  private available(): MailProvider[] {
    return this.cipher ? this.providers.filter((p) => p.configured()) : [];
  }

  private provider(id: MailboxProvider): MailProvider {
    const found = this.available().find((p) => p.id === id);
    if (!found)
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCode.Conflict,
        'This mailbox type is not set up yet.',
      );
    return found;
  }

  async status(userId: string): Promise<MailboxResponse> {
    const record = await this.repo.find(userId);
    return {
      available: this.available().map((p) => p.id),
      connection: record && {
        provider: record.provider,
        email: record.email,
        status: record.status,
        lastSyncedAt: record.lastSyncedAt?.toISOString() ?? null,
        connectedAt: record.createdAt.toISOString(),
      },
    };
  }

  /** The provider's sign-in address. `days` is how far back the first check reads: 30 or 90. */
  start(userId: string, id: MailboxProvider, days: 30 | 90): MailboxStartResponse {
    const provider = this.provider(id);
    const expires = this.clock.now().getTime() + STATE_MINUTES * 60_000;
    return { url: provider.authorizeUrl(this.cipher!.signState(userId, expires, days)) };
  }

  /**
   * The provider sent the person back with a code. Returns false when the round trip cannot be
   * trusted (bad or old state) or the provider refused; true once the mailbox is connected and read.
   */
  async complete(id: MailboxProvider, code: string, state: string): Promise<boolean> {
    if (!this.cipher) return false;
    const verified = this.cipher.verifyState(state, this.clock.now().getTime());
    if (!verified) return false;
    const provider = this.available().find((p) => p.id === id);
    if (!provider) return false;
    try {
      const { refreshToken, email } = await provider.exchange(code);
      await this.repo.save(verified.userId, {
        provider: id,
        email,
        refreshTokenEnc: this.cipher.encrypt(refreshToken),
        syncedUntil: new Date(this.clock.now().getTime() - verified.days * DAY_MS),
      });
    } catch (error) {
      this.log.warn(
        `Mailbox connect failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return false;
    }
    await this.sync(verified.userId).catch(() => undefined);
    return true;
  }

  /** Reads what arrived since the last check. Only bill and payment emails are kept, as what was read. */
  async sync(userId: string): Promise<MailboxSyncResponse> {
    const record = await this.repo.find(userId);
    if (!record)
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'No mailbox is connected.');
    if (record.status !== 'active' || !this.cipher) return { added: 0 };
    const provider = this.available().find((p) => p.id === record.provider);
    if (!provider) return { added: 0 };
    try {
      const { messages, refreshToken } = await provider.fetchSince(
        this.cipher.decrypt(record.refreshTokenEnc),
        new Date(record.syncedUntil.getTime() - OVERLAP_MS),
        BATCH,
      );
      let added = 0;
      for (const m of messages) {
        const pdfs = m.pdfs.map((pdf) => ({
          fileName: pdf.fileName,
          // One file that cannot be fetched must not stop the check: the bill is shown as unread.
          load: () => pdf.load().catch(() => null),
        }));
        const { from, subject, text } = m;
        if (await this.emails.store(userId, { from, subject, text, pdfs })) added += 1;
      }
      const now = this.clock.now();
      const latest = messages.reduce((max, m) => Math.max(max, m.receivedAt.getTime()), 0);
      // A full batch means more is waiting: carry on from the last email read, not from now.
      const until = messages.length >= BATCH ? new Date(latest) : now;
      await this.repo.markSynced(userId, until, now);
      if (refreshToken !== this.cipher.decrypt(record.refreshTokenEnc)) {
        await this.repo.setToken(userId, this.cipher.encrypt(refreshToken));
      }
      return { added };
    } catch (error) {
      if (error instanceof MailAccessRevoked) {
        await this.repo.setStatus(userId, 'expired');
        return { added: 0 };
      }
      this.log.warn(`Mailbox check failed: ${error instanceof Error ? error.message : 'unknown'}`);
      throw new ApiException(
        HttpStatus.BAD_GATEWAY,
        ErrorCode.Internal,
        'The mailbox could not be checked. Try again soon.',
      );
    }
  }

  /** The scheduled check of every active mailbox. One mailbox failing does not stop the others. */
  async syncAll(): Promise<MailboxJobResult> {
    const ids = await this.repo.listActiveUserIds();
    const result: MailboxJobResult = { mailboxes: ids.length, added: 0, failed: 0 };
    for (const id of ids) {
      try {
        result.added += (await this.sync(id)).added;
      } catch {
        result.failed += 1;
      }
    }
    return result;
  }

  async setStatus(
    userId: string,
    status: Extract<MailboxStatus, 'active' | 'paused'>,
  ): Promise<MailboxResponse> {
    const record = await this.repo.find(userId);
    if (!record)
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'No mailbox is connected.');
    // An expired connection needs a new sign-in, not a resume.
    if (record.status === 'expired') {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCode.Conflict,
        'Sign in to the mailbox again.',
      );
    }
    await this.repo.setStatus(userId, status);
    return this.status(userId);
  }

  /** Forgets the connection and its token. With `purge`, also drops the emails still waiting for review. */
  async disconnect(userId: string, purge: boolean): Promise<MailboxResponse> {
    await this.repo.remove(userId);
    if (purge) await this.emails.discardPending(userId);
    return this.status(userId);
  }
}

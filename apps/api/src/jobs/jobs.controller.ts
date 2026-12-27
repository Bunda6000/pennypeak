import { Controller, Get, Headers, HttpStatus } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../auth/public.decorator.js';
import { ApiException } from '../common/api.exception.js';
import { ErrorCode } from '@pennypeak/shared';
import { type MailboxJobResult, MailboxService } from '../mailbox/mailbox.service.js';
import { BillNotifier } from '../push/bill-notifier.js';
import { type PushJobResult, PushService } from '../push/push.service.js';
import { LimitNotifier } from '../push/limit-notifier.js';
import { WeeklyNotifier } from '../push/weekly-notifier.js';
import { type MonthlyJobResult, MonthlyJobService } from './monthly-job.service.js';

/** True when `header` is exactly "Bearer <secret>", compared in constant time. */
export function isCronAuthorized(header: string | undefined, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Called by the scheduler (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`). Not a user
 * endpoint, so it skips the login check and uses its own secret instead; without a configured
 * secret it is closed.
 */
@Public()
@Controller('jobs')
export class JobsController {
  constructor(
    private readonly monthly: MonthlyJobService,
    private readonly push: PushService,
    private readonly notifier: BillNotifier,
    private readonly weekly: WeeklyNotifier,
    private readonly limits: LimitNotifier,
    private readonly mailboxes: MailboxService,
  ) {}

  @Get('monthly')
  run(@Headers('authorization') authorization?: string): Promise<MonthlyJobResult> {
    if (!isCronAuthorized(authorization, process.env.CRON_SECRET)) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ErrorCode.Unauthorized, 'Not authorized.');
    }
    return this.monthly.run();
  }

  /** The daily phone notifications: bills due soon, Sunday's balance question, limits, and the coach's note. */
  @Get('coach-notes')
  async coachNotes(
    @Headers('authorization') authorization?: string,
  ): Promise<
    PushJobResult & { reminders: PushJobResult; weekly: PushJobResult; limits: PushJobResult }
  > {
    if (!isCronAuthorized(authorization, process.env.CRON_SECRET)) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ErrorCode.Unauthorized, 'Not authorized.');
    }
    const reminders = await this.notifier.sendReminders();
    const weekly = await this.weekly.send();
    const limits = await this.limits.send();
    return { ...(await this.push.sendDailyNotes()), reminders, weekly, limits };
  }

  /** Reads new bill emails from every connected mailbox. */
  @Get('mailbox-sync')
  mailboxSync(@Headers('authorization') authorization?: string): Promise<MailboxJobResult> {
    if (!isCronAuthorized(authorization, process.env.CRON_SECRET)) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ErrorCode.Unauthorized, 'Not authorized.');
    }
    return this.mailboxes.syncAll();
  }
}

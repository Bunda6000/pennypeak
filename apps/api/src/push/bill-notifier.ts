import { Inject, Injectable, Logger } from '@nestjs/common';
import { DUE_SOON_DAYS, PUSH_LANGUAGES, type PushLanguage } from '@pennypeak/shared';
import {
  BILLS_REPOSITORY,
  type BillRecord,
  type BillsRepository,
} from '../bills/bills.repository.js';
import { Clock } from '../common/clock.js';
import { USERS_REPOSITORY, type UsersRepository } from '../users/users.repository.js';
import { type ArrivedBill, arrivedMessage, dueMessage } from './bill-text.js';
import {
  PUSH_REPOSITORY,
  type PushRepository,
  type StoredSubscription,
} from './push.repository.js';
import { PUSH_SENDER, type PushMessage, type PushSender } from './push.sender.js';

export interface PushJobResult {
  /** Devices that got a notification. */
  sent: number;
  /** People who had nothing worth a notification today. */
  skipped: number;
  /** Devices the push service reported as gone (removed), or that failed. */
  removed: number;
  failed: number;
}

/** The calendar day, "YYYY-MM-DD", in the given time zone. A zone that cannot be read counts as UTC. */
export function localDay(now: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export const asLanguage = (value: string): PushLanguage =>
  (PUSH_LANGUAGES as readonly string[]).includes(value) ? (value as PushLanguage) : 'en';

const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Phone notifications about bills: one just arrived, and one is due soon. */
@Injectable()
export class BillNotifier {
  private readonly log = new Logger(BillNotifier.name);

  constructor(
    @Inject(PUSH_REPOSITORY) private readonly repository: PushRepository,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
    @Inject(USERS_REPOSITORY) private readonly users: UsersRepository,
    @Inject(BILLS_REPOSITORY) private readonly bills: BillsRepository,
    private readonly clock: Clock,
  ) {}

  /** A forwarded bill arrived. Never throws: the bill is filed whether or not the phone hears of it. */
  async billArrived(userId: string, bill: ArrivedBill): Promise<void> {
    try {
      const devices = await this.repository.listForUser(userId);
      if (devices.length === 0 || !(await this.repository.kinds(userId)).newBills) return;
      const user = await this.users.findById(userId);
      if (!user) return;
      for (const device of devices) {
        await this.deliver(
          device,
          arrivedMessage(bill, user.baseCurrency, asLanguage(device.language)),
        );
      }
    } catch (error) {
      this.log.warn(`Bill notification failed: ${(error as Error).message}`);
    }
  }

  /**
   * The daily job: the unpaid bills due in a few days and those due today, on the device's own day.
   * One person's failure never stops the others.
   */
  async sendReminders(): Promise<PushJobResult> {
    const result: PushJobResult = { sent: 0, skipped: 0, removed: 0, failed: 0 };
    const byUser = new Map<string, StoredSubscription[]>();
    for (const device of await this.repository.listAll()) {
      byUser.set(device.userId, [...(byUser.get(device.userId) ?? []), device]);
    }
    for (const [userId, devices] of byUser) {
      try {
        const user = await this.users.findById(userId);
        const unpaid =
          user && (await this.repository.kinds(userId)).dueSoon
            ? await this.bills.listUnpaid(userId)
            : [];
        let any = false;
        for (const device of devices) {
          const today = localDay(this.clock.now(), device.timeZone);
          for (const days of [0, DUE_SOON_DAYS]) {
            const due = unpaid.filter((b: BillRecord) => b.dueDate === addDays(today, days));
            if (due.length === 0) continue;
            any = true;
            const message = dueMessage(due, days, user!.baseCurrency, asLanguage(device.language));
            const outcome = await this.deliver(device, message);
            if (outcome === 'sent') result.sent += 1;
            else if (outcome === 'gone') result.removed += 1;
            else result.failed += 1;
          }
        }
        if (!any) result.skipped += 1;
      } catch (error) {
        result.failed += 1;
        this.log.warn(`Bill reminder failed for one user: ${(error as Error).message}`);
      }
    }
    return result;
  }

  private async deliver(device: StoredSubscription, message: PushMessage) {
    const outcome = await this.sender.send(device, message);
    if (outcome === 'gone') await this.repository.removeEndpoint(device.endpoint);
    return outcome;
  }
}

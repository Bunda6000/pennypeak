import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  CoachNoteEnvelope,
  PushConfigResponse,
  PushKinds,
  PushLanguage,
  PushSubscribeData,
} from '@pennypeak/shared';
import { Clock } from '../common/clock.js';
import { CoachService } from '../coach/coach.service.js';
import { USERS_REPOSITORY, type UsersRepository } from '../users/users.repository.js';
import { asLanguage, localDay, type PushJobResult } from './bill-notifier.js';
import { calmMessage, categoryMessage, noteMessage, testMessage } from './push-text.js';
import { PUSH_REPOSITORY, type PushRepository } from './push.repository.js';
import { PUSH_SENDER, type PushMessage, type PushSender } from './push.sender.js';

export { localDay, type PushJobResult };

@Injectable()
export class PushService {
  private readonly log = new Logger(PushService.name);

  constructor(
    @Inject(PUSH_REPOSITORY) private readonly repository: PushRepository,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
    @Inject(USERS_REPOSITORY) private readonly users: UsersRepository,
    private readonly coach: CoachService,
    private readonly clock: Clock,
  ) {}

  async config(userId: string): Promise<PushConfigResponse> {
    const [devices, kinds] = await Promise.all([
      this.repository.listForUser(userId),
      this.repository.kinds(userId),
    ]);
    return { publicKey: this.sender.publicKey(), subscribed: devices.length > 0, kinds };
  }

  async setKinds(userId: string, kinds: PushKinds): Promise<PushKinds> {
    await this.repository.setKinds(userId, kinds);
    return kinds;
  }

  async subscribe(userId: string, data: PushSubscribeData): Promise<void> {
    await this.repository.save(userId, {
      endpoint: data.endpoint,
      p256dh: data.keys.p256dh,
      auth: data.keys.auth,
      language: data.language,
      timeZone: data.timeZone,
    });
  }

  unsubscribe(userId: string, endpoint: string): Promise<void> {
    return this.repository.remove(userId, endpoint);
  }

  /** Sends a test notification to the user's own devices. Returns how many arrived. */
  async test(userId: string): Promise<number> {
    let delivered = 0;
    for (const device of await this.repository.listForUser(userId)) {
      const outcome = await this.sender.send(device, testMessage(asLanguage(device.language)));
      if (outcome === 'sent') delivered += 1;
      if (outcome === 'gone') await this.repository.removeEndpoint(device.endpoint);
    }
    return delivered;
  }

  /**
   * The daily job: for each person with a subscribed device, today's coach note as one
   * notification per device, but only when there is something to do: a category above its usual
   * (once a month each), money for a goal, or a pace clearly under or over the plan.
   * One person's failure never stops the others.
   */
  async sendDailyNotes(): Promise<PushJobResult> {
    const result: PushJobResult = { sent: 0, skipped: 0, removed: 0, failed: 0 };
    const byUser = new Map<string, Awaited<ReturnType<PushRepository['listAll']>>>();
    for (const device of await this.repository.listAll()) {
      byUser.set(device.userId, [...(byUser.get(device.userId) ?? []), device]);
    }
    for (const [userId, devices] of byUser) {
      try {
        const user = await this.users.findById(userId);
        if (!user || !(await this.repository.kinds(userId)).coachNotes) {
          result.skipped += 1;
          continue;
        }
        // The note is for the day where the device is, so it is built once per local day.
        const notes = new Map<string, CoachNoteEnvelope>();
        const named = new Map<string, boolean>();
        const arrived = new Map<string, { categoryId: string; month: string }>();
        let any = false;
        for (const device of devices) {
          const day = localDay(this.clock.now(), device.timeZone);
          if (!notes.has(day)) notes.set(day, await this.coach.note(userId, day));
          const today = notes.get(day)!;
          const high = today.category && {
            categoryId: today.category.category.categoryId,
            month: today.category.month,
          };
          const key = high ? `${high.categoryId} ${high.month}` : '';
          if (high && !named.has(key)) {
            named.set(key, await this.repository.wasNamed(userId, high.categoryId, high.month));
          }
          if (named.get(key)) continue;
          const message = messageOf(today, user.baseCurrency, asLanguage(device.language));
          if (!message) continue;
          any = true;
          const outcome = await this.sender.send(device, message);
          if (outcome === 'sent') {
            result.sent += 1;
            if (high) arrived.set(key, high);
          } else if (outcome === 'gone') {
            await this.repository.removeEndpoint(device.endpoint);
            result.removed += 1;
          } else result.failed += 1;
        }
        for (const { categoryId, month } of arrived.values()) {
          await this.repository.setNamed(userId, categoryId, month);
        }
        if (!any) result.skipped += 1;
      } catch (error) {
        result.failed += 1;
        this.log.warn(`Coach notification failed for one user: ${(error as Error).message}`);
      }
    }
    return result;
  }
}

/** The same order as on the Coach page. A category with a limit has a notification of its own. */
function messageOf(
  today: CoachNoteEnvelope,
  currency: string,
  language: PushLanguage,
): PushMessage | null {
  if (today.category) {
    if (today.category.category.limitMinor !== null) return null;
    return categoryMessage(today.category, currency, language);
  }
  if (today.calm) return calmMessage(today.calm.goal, currency, language);
  return today.note && noteMessage(today.note, currency, language);
}

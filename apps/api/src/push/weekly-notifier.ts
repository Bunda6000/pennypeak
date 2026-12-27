import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PushLanguage } from '@pennypeak/shared';
import { Clock } from '../common/clock.js';
import { WeeklyChecksService } from '../weekly-checks/weekly-checks.service.js';
import { asLanguage, localDay, type PushJobResult } from './bill-notifier.js';
import {
  PUSH_REPOSITORY,
  type PushRepository,
  type StoredSubscription,
} from './push.repository.js';
import { PUSH_SENDER, type PushSender } from './push.sender.js';

const WORDS: Record<PushLanguage, { title: string; body: string }> = {
  en: { title: "What's in your account?", body: 'One number, and your week is done.' },
  mk: { title: 'Колку имате на сметката?', body: 'Еден износ, и неделата е готова.' },
  de: { title: 'Wie viel ist auf deinem Konto?', body: 'Eine Zahl, und deine Woche ist erledigt.' },
  fr: {
    title: 'Combien avez-vous sur votre compte ?',
    body: 'Un montant, et votre semaine est faite.',
  },
};

const isSunday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0;

/** Sunday's question to people who check their balance weekly (ADR-074). */
@Injectable()
export class WeeklyNotifier {
  private readonly log = new Logger(WeeklyNotifier.name);

  constructor(
    @Inject(PUSH_REPOSITORY) private readonly repository: PushRepository,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
    private readonly checks: WeeklyChecksService,
    private readonly clock: Clock,
  ) {}

  async send(): Promise<PushJobResult> {
    const result: PushJobResult = { sent: 0, skipped: 0, removed: 0, failed: 0 };
    for (const device of await this.repository.listAll()) {
      try {
        const outcome = await this.sendTo(device);
        if (outcome === 'sent') result.sent += 1;
        else if (outcome === null) result.skipped += 1;
        else if (outcome === 'gone') {
          await this.repository.removeEndpoint(device.endpoint);
          result.removed += 1;
        } else result.failed += 1;
      } catch (error) {
        result.failed += 1;
        this.log.warn(`Weekly question failed for one device: ${(error as Error).message}`);
      }
    }
    return result;
  }

  private async sendTo(device: StoredSubscription) {
    const today = localDay(this.clock.now(), device.timeZone);
    if (!isSunday(today)) return null;
    if ((await this.repository.kinds(device.userId)).weekly === false) return null;
    if (!(await this.checks.status(device.userId, today)).due) return null;
    return this.sender.send(device, {
      ...WORDS[asLanguage(device.language)],
      url: '/?check=1',
      urgent: false,
    });
  }
}

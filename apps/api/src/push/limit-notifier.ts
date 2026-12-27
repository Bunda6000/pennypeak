import { Inject, Injectable, Logger } from '@nestjs/common';
import { categoryName, type PushLanguage } from '@pennypeak/shared';
import { CategorySpendingService } from '../category-spending/category-spending.service.js';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { USERS_REPOSITORY, type UsersRepository } from '../users/users.repository.js';
import { asLanguage, localDay, type PushJobResult } from './bill-notifier.js';
import {
  PUSH_REPOSITORY,
  type PushRepository,
  type StoredSubscription,
} from './push.repository.js';
import { PUSH_SENDER, type PushSender } from './push.sender.js';
import { formatPushMoney } from './push-text.js';

const WORDS: Record<PushLanguage, { left: string; over: string; body: string; overBody: string }> =
  {
    en: {
      left: '{name}: {amount} left for {days} days',
      over: '{name}: {amount} over your limit',
      body: 'About {week} a week keeps you within {limit}.',
      overBody: 'Your limit this month was {limit}.',
    },
    mk: {
      left: '{name}: уште {amount} за {days} дена',
      over: '{name}: {amount} над вашиот лимит',
      body: 'Со околу {week} неделно останувате во рамките на {limit}.',
      overBody: 'Вашиот лимит овој месец беше {limit}.',
    },
    de: {
      left: '{name}: noch {amount} für {days} Tage',
      over: '{name}: {amount} über deinem Limit',
      body: 'Mit etwa {week} pro Woche bleibst du unter {limit}.',
      overBody: 'Dein Limit in diesem Monat war {limit}.',
    },
    fr: {
      left: '{name} : encore {amount} pour {days} jours',
      over: '{name} : {amount} au-dessus de votre limite',
      body: 'Environ {week} par semaine vous garde sous {limit}.',
      overBody: 'Votre limite ce mois-ci était de {limit}.',
    },
  };

/** One warning a month for a category that is heading over its limit, or is over it (ADR-075). */
@Injectable()
export class LimitNotifier {
  private readonly log = new Logger(LimitNotifier.name);

  constructor(
    @Inject(PUSH_REPOSITORY) private readonly repository: PushRepository,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
    @Inject(USERS_REPOSITORY) private readonly users: UsersRepository,
    private readonly spending: CategorySpendingService,
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async send(): Promise<PushJobResult> {
    const result: PushJobResult = { sent: 0, skipped: 0, removed: 0, failed: 0 };
    const byUser = new Map<string, StoredSubscription[]>();
    for (const device of await this.repository.listAll()) {
      byUser.set(device.userId, [...(byUser.get(device.userId) ?? []), device]);
    }
    for (const [userId, devices] of byUser) {
      try {
        if (!(await this.warn(userId, devices, result))) result.skipped += 1;
      } catch (error) {
        result.failed += 1;
        this.log.warn(`Limit warning failed for one user: ${(error as Error).message}`);
      }
    }
    return result;
  }

  private async warn(
    userId: string,
    devices: StoredSubscription[],
    result: PushJobResult,
  ): Promise<boolean> {
    const limits = await this.prisma.categoryLimit.findMany({ where: { userId } });
    if (limits.length === 0 || (await this.repository.kinds(userId)).limits === false) return false;
    const user = await this.users.findById(userId);
    if (!user) return false;
    const today = localDay(this.clock.now(), devices[0]!.timeZone);
    const view = await this.spending.month(userId, undefined, today);
    const warned = new Set(
      limits.filter((l) => l.warnedMonth === view.month).map((l) => l.categoryId),
    );
    const due: typeof view.categories = [];
    for (const c of view.categories) {
      if (c.limitState !== 'heading' && c.limitState !== 'over') continue;
      if (warned.has(c.categoryId)) continue;
      // The coach may have named it before it had a limit.
      if (!(await this.repository.wasNamed(userId, c.categoryId, view.month))) due.push(c);
    }
    for (const category of due) {
      const left = category.limitMinor! - category.spentMinor;
      const days = Math.max(1, view.daysInMonth - view.day);
      let arrived = false;
      for (const device of devices) {
        const language = asLanguage(device.language);
        const words = WORDS[language];
        const money = (minor: number) => formatPushMoney(minor, user.baseCurrency, language);
        const fill = (text: string) =>
          text
            .replace('{name}', categoryName(category.categoryName, language))
            .replace('{amount}', money(Math.abs(left)))
            .replace('{days}', String(days))
            .replace('{week}', money(Math.floor(((left / days) * Math.min(7, days)) / 100) * 100))
            .replace('{limit}', money(category.limitMinor!));
        const outcome = await this.sender.send(device, {
          title: fill(left < 0 ? words.over : words.left),
          body: fill(left < 0 ? words.overBody : words.body),
          url: `/spending/${category.categoryId}`,
          urgent: false,
        });
        if (outcome === 'sent') {
          result.sent += 1;
          arrived = true;
        } else if (outcome === 'gone') {
          await this.repository.removeEndpoint(device.endpoint);
          result.removed += 1;
        } else result.failed += 1;
      }
      if (arrived) {
        await this.repository.setNamed(userId, category.categoryId, view.month);
        await this.prisma.categoryLimit.updateMany({
          where: { userId, categoryId: category.categoryId },
          data: { warnedMonth: view.month },
        });
      }
    }
    return due.length > 0;
  }
}

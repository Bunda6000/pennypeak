import { Inject, Injectable, Logger } from '@nestjs/common';
import { EMAIL_AI_DAILY_LIMIT, type ReadEmail, type ReaderPlace } from '@pennypeak/shared';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  MERCHANT_CLASSIFIER,
  type MerchantClassifier,
} from '../smart-import/merchant-classifier.js';
import { type EmailText, parseEmailBill, textForAi } from './email-bill-text.js';

export type EmailBillAnswer =
  { result: 'read'; read: ReadEmail } | { result: 'nothing' | 'limit' | 'failed' };

const KIND = 'email';

/** Asks AI to read a bill email. The caller makes sure the person agreed to it. */
@Injectable()
export class EmailBillAi {
  private readonly logger = new Logger(EmailBillAi.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(MERCHANT_CLASSIFIER) private readonly provider: MerchantClassifier,
  ) {}

  get available(): boolean {
    return this.provider.available;
  }

  async read(userId: string, email: EmailText, place: ReaderPlace): Promise<EmailBillAnswer> {
    if (!this.available) return { result: 'failed' };
    const day = this.clock.now().toISOString().slice(0, 10);
    if (!(await this.take(userId, day))) return { result: 'limit' };
    const sent = textForAi(email);
    let reply: string;
    try {
      reply = await this.provider.readEmailBill(sent);
    } catch (error) {
      await this.giveBack(userId, day);
      this.logger.warn(`AI email failed: ${error instanceof Error ? error.message : 'unknown'}`);
      return { result: 'failed' };
    }
    const read = parseEmailBill(reply, sent, email, place, day);
    // What was found, never what it says.
    this.logger.log(
      `AI email: ${read ? `${read.kind}, date ${read.dueDate || read.paidOn ? 'yes' : 'no'}` : 'nothing'}`,
    );
    return read ? { result: 'read', read } : { result: 'nothing' };
  }

  /** Counts one before asking, so that many emails at once cannot go over the limit. */
  private async take(userId: string, day: string): Promise<boolean> {
    await this.prisma.aiUsage.createMany({
      data: [{ userId, day, kind: KIND, count: 0 }],
      skipDuplicates: true,
    });
    const { count } = await this.prisma.aiUsage.updateMany({
      where: { userId, day, kind: KIND, count: { lt: EMAIL_AI_DAILY_LIMIT } },
      data: { count: { increment: 1 } },
    });
    return count === 1;
  }

  private async giveBack(userId: string, day: string): Promise<void> {
    await this.prisma.aiUsage.updateMany({
      where: { userId, day, kind: KIND, count: { gt: 0 } },
      data: { count: { decrement: 1 } },
    });
  }
}

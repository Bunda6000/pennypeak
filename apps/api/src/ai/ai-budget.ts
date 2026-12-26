import { Logger } from '@nestjs/common';
import type { Clock } from '../common/clock.js';
import type { PrismaService } from '../prisma/prisma.service.js';

/** What the provider charges per million tokens (Claude Haiku 5.5), in dollars. */
const INPUT_USD = 0.1;
const OUTPUT_USD = 0.5;
const DEFAULT_CAP_USD = 10;

/** The most to spend on AI in a month, for everyone together; AI_MONTHLY_CAP_USD changes it. */
export function monthlyCapUsd(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.AI_MONTHLY_CAP_USD?.trim() || NaN);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_CAP_USD;
}

/**
 * Stops every AI feature for the rest of the month once the cap is reached, so that a mistake or
 * misuse cannot run up a bill. The app works without AI, as when the provider is down.
 */
export class AiBudget {
  private readonly logger = new Logger(AiBudget.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly capUsd: number = monthlyCapUsd(),
  ) {}

  private month(): string {
    return this.clock.now().toISOString().slice(0, 7);
  }

  /** Throws when this month's money is spent. */
  async check(): Promise<void> {
    const row = await this.prisma.aiSpend.findUnique({ where: { month: this.month() } });
    if (Number(row?.microUsd ?? 0) >= this.capUsd * 1_000_000) {
      this.logger.error(`AI is off until next month: the cap of $${this.capUsd} is reached`);
      throw new Error('The monthly AI cap is reached');
    }
  }

  async add(inputTokens: number, outputTokens: number): Promise<void> {
    // Dollars per million tokens is the same number as millionths of a dollar per token.
    const microUsd = Math.ceil(inputTokens * INPUT_USD + outputTokens * OUTPUT_USD);
    if (!(microUsd > 0)) return;
    const month = this.month();
    await this.prisma.aiSpend.upsert({
      where: { month },
      create: { month, microUsd },
      update: { microUsd: { increment: microUsd } },
    });
  }
}

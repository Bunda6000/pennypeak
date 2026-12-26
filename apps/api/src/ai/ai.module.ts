import { Module } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { classifierFromEnv } from '../smart-import/anthropic-merchant-classifier.js';
import {
  DisabledMerchantClassifier,
  MERCHANT_CLASSIFIER,
} from '../smart-import/merchant-classifier.js';
import { AiBudget } from './ai-budget.js';
import { EmailBillAi } from './email-bill-ai.js';

/** The AI provider, shared by everything that asks it. Off until ANTHROPIC_API_KEY is set (ADR-057). */
@Module({
  providers: [
    Clock,
    {
      provide: MERCHANT_CLASSIFIER,
      inject: [PrismaService, Clock],
      useFactory: (prisma: PrismaService, clock: Clock) =>
        classifierFromEnv(process.env, new AiBudget(prisma, clock)) ??
        new DisabledMerchantClassifier(),
    },
    EmailBillAi,
  ],
  exports: [MERCHANT_CLASSIFIER, EmailBillAi],
})
export class AiModule {}

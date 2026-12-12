import { Module } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { classifierFromEnv } from './anthropic-merchant-classifier.js';
import { DisabledMerchantClassifier, MERCHANT_CLASSIFIER } from './merchant-classifier.js';
import { SmartImportController } from './smart-import.controller.js';
import { SmartImportService } from './smart-import.service.js';

@Module({
  controllers: [SmartImportController],
  providers: [
    Clock,
    // The AI step is off until ANTHROPIC_API_KEY is set on the API project (ADR-057).
    {
      provide: MERCHANT_CLASSIFIER,
      useFactory: () => classifierFromEnv() ?? new DisabledMerchantClassifier(),
    },
    SmartImportService,
  ],
})
export class SmartImportModule {}

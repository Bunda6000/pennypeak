import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { Clock } from '../common/clock.js';
import { SmartImportController } from './smart-import.controller.js';
import { SmartImportService } from './smart-import.service.js';

@Module({
  imports: [AiModule],
  controllers: [SmartImportController],
  providers: [Clock, SmartImportService],
})
export class SmartImportModule {}

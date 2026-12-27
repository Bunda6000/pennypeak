import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { Clock } from '../common/clock.js';
import { IncomeModule } from '../income/income.module.js';
import { WeeklyChecksController } from './weekly-checks.controller.js';
import { WeeklyChecksService } from './weekly-checks.service.js';

@Module({
  imports: [IncomeModule, CategoriesModule],
  controllers: [WeeklyChecksController],
  providers: [WeeklyChecksService, Clock],
  exports: [WeeklyChecksService],
})
export class WeeklyChecksModule {}

import { Module } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { IncomeModule } from '../income/income.module.js';
import { TransactionsModule } from '../transactions/transactions.module.js';
import { CategorySpendingController } from './category-spending.controller.js';
import { CategorySpendingService } from './category-spending.service.js';

@Module({
  imports: [IncomeModule, TransactionsModule],
  controllers: [CategorySpendingController],
  providers: [CategorySpendingService, Clock],
  exports: [CategorySpendingService],
})
export class CategorySpendingModule {}

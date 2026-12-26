import { Module } from '@nestjs/common';
import { BillsModule } from '../bills/bills.module.js';
import { GoalsModule } from '../goals/goals.module.js';
import { IncomeModule } from '../income/income.module.js';
import { TransactionsModule } from '../transactions/transactions.module.js';
import { LeftToSpendService } from './left-to-spend.service.js';
import { SummaryController } from './summary.controller.js';
import { Clock } from '../common/clock.js';
import { SummaryService } from './summary.service.js';

@Module({
  imports: [BillsModule, GoalsModule, IncomeModule, TransactionsModule],
  controllers: [SummaryController],
  providers: [SummaryService, LeftToSpendService, Clock],
  exports: [SummaryService, LeftToSpendService],
})
export class SummaryModule {}

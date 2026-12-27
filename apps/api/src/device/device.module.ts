import { type DynamicModule, Global, Module } from '@nestjs/common';
import { BackupModule } from '../backup/backup.module.js';
import { CategorySpendingModule } from '../category-spending/category-spending.module.js';
import { WeeklyChecksModule } from '../weekly-checks/weekly-checks.module.js';
import { BalanceCheckInsModule } from '../balance-check-ins/balance-check-ins.module.js';
import { BillsModule } from '../bills/bills.module.js';
import { BudgetImportModule } from '../budget-import/budget-import.module.js';
import { BudgetModule } from '../budget/budget.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { CoachModule } from '../coach/coach.module.js';
import { Clock } from '../common/clock.js';
import { ExportModule } from '../export/export.module.js';
import { ForecastModule } from '../forecast/forecast.module.js';
import { GoalsModule } from '../goals/goals.module.js';
import { HealthScoreModule } from '../health-score/health-score.module.js';
import { IdeaDismissalsModule } from '../idea-dismissals/idea-dismissals.module.js';
import { IncomeModule } from '../income/income.module.js';
import { InsightsModule } from '../insights/insights.module.js';
import { LoansModule } from '../loans/loans.module.js';
import { ObligationLedgerModule } from '../obligation-ledger/obligation-ledger.module.js';
import { ObligationRemovalModule } from '../obligation-removal/obligation-removal.module.js';
import { ObligationsModule } from '../obligations/obligations.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SmartImportModule } from '../smart-import/smart-import.module.js';
import { SummaryModule } from '../summary/summary.module.js';
import { TransactionsModule } from '../transactions/transactions.module.js';
import { UsersModule } from '../users/users.module.js';
import { DeviceMeController } from './device-me.controller.js';

@Global()
@Module({})
class DevicePrismaModule {
  static register(prisma: PrismaService): DynamicModule {
    return {
      module: DevicePrismaModule,
      providers: [{ provide: PrismaService, useValue: prisma }],
      exports: [PrismaService],
    };
  }
}

/**
 * The part of the API that runs on a phone or computer: everything about money, none of what needs
 * a server (sign-in, e-mail, notifications, feedback, scheduled jobs). See ADR-060.
 */
@Module({
  imports: [
    UsersModule,
    CategoriesModule,
    TransactionsModule,
    IncomeModule,
    SummaryModule,
    InsightsModule,
    ObligationsModule,
    ObligationLedgerModule,
    BalanceCheckInsModule,
    WeeklyChecksModule,
    CategorySpendingModule,
    ForecastModule,
    CoachModule,
    ExportModule,
    BackupModule,
    IdeaDismissalsModule,
    GoalsModule,
    HealthScoreModule,
    BudgetImportModule,
    BillsModule,
    LoansModule,
    ObligationRemovalModule,
    BudgetModule,
    SmartImportModule,
  ],
  controllers: [DeviceMeController],
  providers: [Clock],
})
class DeviceFeaturesModule {}

export function deviceModule(prisma: PrismaService): DynamicModule {
  return {
    module: DeviceFeaturesModule,
    imports: [DevicePrismaModule.register(prisma)],
  };
}

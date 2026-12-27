import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Clock } from './common/clock.js';
import { RequestRateLimitGuard } from './common/request-rate-limit.guard.js';
import { AuthModule } from './auth/auth.module.js';
import { BackupModule } from './backup/backup.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { CoachModule } from './coach/coach.module.js';
import { ConnectorModule } from './connector/connector.module.js';
import { ExportModule } from './export/export.module.js';
import { FeedbackModule } from './feedback/feedback.module.js';
import { ForecastModule } from './forecast/forecast.module.js';
import { GoalsModule } from './goals/goals.module.js';
import { HealthScoreModule } from './health-score/health-score.module.js';
import { HealthModule } from './health/health.module.js';
import { InboundEmailModule } from './inbound-email/inbound-email.module.js';
import { MailboxModule } from './mailbox/mailbox.module.js';
import { IncomeModule } from './income/income.module.js';
import { BillsModule } from './bills/bills.module.js';
import { BudgetModule } from './budget/budget.module.js';
import { InsightsModule } from './insights/insights.module.js';
import { LoansModule } from './loans/loans.module.js';
import { BudgetImportModule } from './budget-import/budget-import.module.js';
import { IdeaDismissalsModule } from './idea-dismissals/idea-dismissals.module.js';
import { PushModule } from './push/push.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { CategorySpendingModule } from './category-spending/category-spending.module.js';
import { WeeklyChecksModule } from './weekly-checks/weekly-checks.module.js';
import { BalanceCheckInsModule } from './balance-check-ins/balance-check-ins.module.js';
import { ObligationLedgerModule } from './obligation-ledger/obligation-ledger.module.js';
import { ObligationRemovalModule } from './obligation-removal/obligation-removal.module.js';
import { ObligationsModule } from './obligations/obligations.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RatesModule } from './rates/rates.module.js';
import { SmartImportModule } from './smart-import/smart-import.module.js';
import { SummaryModule } from './summary/summary.module.js';
import { TransactionsModule } from './transactions/transactions.module.js';

@Module({
  imports: [
    PrismaModule,
    HealthModule,
    AuthModule,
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
    JobsModule,
    ForecastModule,
    CoachModule,
    ExportModule,
    BackupModule,
    PushModule,
    IdeaDismissalsModule,
    FeedbackModule,
    GoalsModule,
    HealthScoreModule,
    BudgetImportModule,
    BillsModule,
    LoansModule,
    ObligationRemovalModule,
    BudgetModule,
    SmartImportModule,
    RatesModule,
    InboundEmailModule,
    MailboxModule,
    ConnectorModule,
  ],
  providers: [Clock, { provide: APP_GUARD, useClass: RequestRateLimitGuard }],
})
export class AppModule {}

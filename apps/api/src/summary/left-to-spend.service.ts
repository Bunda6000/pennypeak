import {
  leftToSpend,
  MIN_SPENDING_DAYS,
  monthlyTotals,
  monthSpendingKnown,
  shiftMonth,
} from '@pennypeak/finance-engine';
import { Inject, Injectable } from '@nestjs/common';
import type { LeftToSpendResponse } from '@pennypeak/shared';
import { Clock } from '../common/clock.js';
import { deviceDay } from '../common/device-day.js';
import { BILLS_REPOSITORY, type BillsRepository } from '../bills/bills.repository.js';
import { BillsService } from '../bills/bills.service.js';
import { GoalsService } from '../goals/goals.service.js';
import { INCOME_REPOSITORY, type IncomeRepository } from '../income/income.repository.js';
import {
  TRANSACTIONS_REPOSITORY,
  type TransactionsRepository,
} from '../transactions/transactions.repository.js';

/** What is still free to spend in a month (ADR-063). The maths is in the finance engine. */
@Injectable()
export class LeftToSpendService {
  constructor(
    @Inject(INCOME_REPOSITORY) private readonly income: IncomeRepository,
    @Inject(TRANSACTIONS_REPOSITORY) private readonly transactions: TransactionsRepository,
    @Inject(BILLS_REPOSITORY) private readonly bills: BillsRepository,
    private readonly billsService: BillsService,
    private readonly goals: GoalsService,
    private readonly clock: Clock,
  ) {}

  async month(
    userId: string,
    month: string,
    today?: string,
  ): Promise<LeftToSpendResponse & { paceKnown: boolean }> {
    const day = deviceDay(this.clock.now(), today);
    // Catch up first: on the first day of a month its bills may not have been created yet, and
    // money that is already promised would look free.
    await this.billsService.sync(userId);
    const [sources, spentMinor, billsPaidMinor, bills, goals, days] = await Promise.all([
      this.income.list(userId),
      this.transactions.sumMonth(userId, month),
      this.bills.sumPaidInMonth(userId, month),
      this.bills.listMonth(userId, month),
      this.goals.monthPlans(userId, month),
      this.transactions.everydayDays(userId, shiftMonth(month, -1), month),
    ]);
    const billsToPayMinor = bills
      .filter((bill) => bill.paid === null)
      .reduce((total, bill) => total + (bill.actualAmountMinor ?? bill.expectedAmountMinor), 0);
    // Only the running month can be half known; another one is shown as it was recorded.
    const { known, entryDays, quietDays, paceKnown } = monthSpendingKnown(
      day.startsWith(month) ? day : `${month}-01`,
      days,
    );
    return {
      month,
      ...leftToSpend({
        incomeMinor: monthlyTotals(month, sources, spentMinor).income,
        spentMinor,
        billsPaidMinor,
        billsToPayMinor,
        goals,
      }),
      spending: { known, entryDays, neededDays: MIN_SPENDING_DAYS, quietDays },
      paceKnown,
    };
  }
}

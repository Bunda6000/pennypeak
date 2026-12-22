import { leftToSpend, monthlyTotals } from '@pennypeak/finance-engine';
import { Inject, Injectable } from '@nestjs/common';
import type { LeftToSpendResponse } from '@pennypeak/shared';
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
  ) {}

  async month(userId: string, month: string): Promise<LeftToSpendResponse> {
    // Catch up first: on the first day of a month its bills may not have been created yet, and
    // money that is already promised would look free.
    await this.billsService.sync(userId);
    const [sources, spentMinor, billsPaidMinor, bills, goals] = await Promise.all([
      this.income.list(userId),
      this.transactions.sumMonth(userId, month),
      this.bills.sumPaidInMonth(userId, month),
      this.bills.listMonth(userId, month),
      this.goals.monthPlans(userId, month),
    ]);
    const billsToPayMinor = bills
      .filter((bill) => bill.paid === null)
      .reduce((total, bill) => total + (bill.actualAmountMinor ?? bill.expectedAmountMinor), 0);
    return {
      month,
      ...leftToSpend({
        incomeMinor: monthlyTotals(month, sources, spentMinor).income,
        spentMinor,
        billsPaidMinor,
        billsToPayMinor,
        goals,
      }),
    };
  }
}

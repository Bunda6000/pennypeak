import {
  healthScore,
  incomeInMonth,
  isFullMonth,
  monthsEndingAt,
  monthlyTotals,
  readyOn,
  shiftMonth,
} from '@pennypeak/finance-engine';
import { Inject, Injectable } from '@nestjs/common';
import type { HealthScoreResponse } from '@pennypeak/shared';
import { Clock } from '../common/clock.js';
import { GoalsService } from '../goals/goals.service.js';
import { INCOME_REPOSITORY, type IncomeRepository } from '../income/income.repository.js';
import {
  TRANSACTIONS_REPOSITORY,
  type TransactionsRepository,
} from '../transactions/transactions.repository.js';

/** How many complete months the score looks back over. */
export const HEALTH_MONTHS = 6;

@Injectable()
export class HealthScoreService {
  constructor(
    @Inject(INCOME_REPOSITORY) private readonly income: IncomeRepository,
    @Inject(TRANSACTIONS_REPOSITORY) private readonly transactions: TransactionsRepository,
    private readonly goals: GoalsService,
    private readonly clock: Clock,
  ) {}

  /**
   * Scores the last complete months that had income and whose spending is known (ADR-073). Without
   * one there is no score, only the day there can be one: a salary with nothing spent from it would
   * otherwise score best of all. `what` applies a what-if to every month looked at (NM-61), so the score can be compared before and after.
   */
  async compute(
    userId: string,
    what?: { incomeChange?: number; expenseChangeMinor?: number },
  ): Promise<HealthScoreResponse> {
    const today = this.clock.now().toISOString().slice(0, 10);
    const current = today.slice(0, 7);
    const window = monthsEndingAt(shiftMonth(current, -1), HEALTH_MONTHS);
    const [sources, expensesByMonth, days, { goals }] = await Promise.all([
      this.income.list(userId),
      this.transactions.sumByMonth(userId, window[0]!, current),
      this.transactions.everydayDays(userId, window[0]!, current),
      this.goals.list(userId),
    ]);

    const used = window
      .filter((m) => isFullMonth(m, days))
      .map((m) => monthlyTotals(m, sources, expensesByMonth[m] ?? 0))
      .filter((t) => t.income > 0);
    const savedMinor = goals.reduce((total, g) => total + g.savedMinor, 0);

    const result = healthScore({
      months: used.map((t) => ({
        income: Math.round(t.income * (1 + (what?.incomeChange ?? 0))),
        expenses: Math.max(0, t.expenses + (what?.expenseChangeMinor ?? 0)),
      })),
      savedMinor,
      goalStatuses: goals.map((g) => g.status),
    });
    const waiting = used.length === 0 && incomeInMonth(sources, current) > 0;
    return {
      ...result,
      months: used.map((t) => t.month),
      readyOn: waiting ? readyOn(today, days) : null,
      savedMinor,
    };
  }
}

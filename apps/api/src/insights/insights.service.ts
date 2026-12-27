import {
  ideaBars,
  ideaCounts,
  ideaReference,
  monthlyHistory,
  monthsEndingAt,
  savingsIdeas,
  shiftMonth,
} from '@pennypeak/finance-engine';
import { Inject, Injectable } from '@nestjs/common';
import {
  HISTORY_MONTHS,
  type HistoryResponse,
  type IdeaSettingsData,
  type IdeaSettingsResponse,
  type MonthBreakdownResponse,
  type SavingsIdeasResponse,
  TOP_EXPENSES,
  UNSORTED_CATEGORY,
} from '@pennypeak/shared';
import {
  IDEA_SETTINGS_REPOSITORY,
  type IdeaSettingsRepository,
} from './idea-settings.repository.js';
import { INCOME_REPOSITORY, type IncomeRepository } from '../income/income.repository.js';
import {
  TRANSACTIONS_REPOSITORY,
  type TransactionsRepository,
} from '../transactions/transactions.repository.js';

@Injectable()
export class InsightsService {
  constructor(
    @Inject(INCOME_REPOSITORY) private readonly income: IncomeRepository,
    @Inject(TRANSACTIONS_REPOSITORY) private readonly transactions: TransactionsRepository,
    @Inject(IDEA_SETTINGS_REPOSITORY) private readonly settings: IdeaSettingsRepository,
  ) {}

  /** How many ideas the coach shows and which categories it leaves out. */
  ideaSettings(userId: string): Promise<IdeaSettingsResponse> {
    return this.settings.get(userId);
  }

  saveIdeaSettings(userId: string, data: IdeaSettingsData): Promise<IdeaSettingsResponse> {
    return this.settings.save(userId, data);
  }

  /** Where one month's money went ("YYYY-MM"): totals per category and the biggest transactions. */
  async breakdown(userId: string, month: string): Promise<MonthBreakdownResponse> {
    const [categories, top] = await Promise.all([
      this.transactions.sumByCategory(userId, month),
      this.transactions.listBiggest(userId, month, TOP_EXPENSES),
    ]);
    return { month, categories, top };
  }

  /** The HISTORY_MONTHS months ending at `month`, oldest first. The maths is in the finance engine. */
  async history(userId: string, month: string): Promise<HistoryResponse> {
    const months = monthsEndingAt(month, HISTORY_MONTHS);
    const [sources, expensesByMonth] = await Promise.all([
      this.income.list(userId),
      this.transactions.sumByMonth(userId, months[0]!, month),
    ]);
    return {
      months: monthlyHistory(month, HISTORY_MONTHS, sources, expensesByMonth).map((m) => ({
        month: m.month,
        incomeMinor: m.income,
        expensesMinor: m.expenses,
        netMinor: m.net,
        cumulativeNetMinor: m.cumulativeNet,
        savingsRate: m.savingsRate,
      })),
    };
  }

  /**
   * Suggestions from the complete months before `month` (up to six that had spending), by the
   * rules in the finance engine. Every idea says why and how its saving was worked out.
   */
  async ideas(userId: string, month: string): Promise<SavingsIdeasResponse> {
    const window = monthsEndingAt(shiftMonth(month, -1), 6);
    const rows = await Promise.all(window.map((m) => this.transactions.sumByCategory(userId, m)));
    const byMonth = Object.fromEntries(
      window.map((m, i) => [
        m,
        // Nobody can cut back on "Not sorted yet".
        rows[i]!.filter((r) => r.categoryName !== UNSORTED_CATEGORY).map((r) => ({
          categoryId: r.categoryId,
          categoryName: r.categoryName,
          amountMinor: r.amountMinor,
        })),
      ]),
    );
    const months = window.filter((m) => byMonth[m]!.length > 0);
    const [{ level, excludedCategoryIds }, sources] = await Promise.all([
      this.settings.get(userId),
      this.income.list(userId),
    ]);
    // What the person earns in a typical month of the window. Without any income recorded the
    // engine falls back to a stand-in worked out from spending.
    const monthlyIncomeMinor = Math.round(
      monthlyHistory(window[window.length - 1]!, window.length, sources, {}).reduce(
        (t, m) => t + m.income,
        0,
      ) / window.length,
    );
    const options = { level, monthlyIncomeMinor, excludedCategoryIds };
    const ideas = savingsIdeas(months, byMonth, options);
    const counts = ideaCounts(months, byMonth, options);
    const reference = ideaReference(months, byMonth, monthlyIncomeMinor);
    const trimStartMinor = {
      fewer: ideaBars('fewer', reference).trimMinor,
      balanced: ideaBars('balanced', reference).trimMinor,
      more: ideaBars('more', reference).trimMinor,
    };
    const totalMonthlyMinor = ideas.reduce((t, i) => t + i.monthlyImpactMinor, 0);
    return {
      level,
      counts,
      trimStartMinor,
      months,
      ideas,
      totalMonthlyMinor,
      totalYearlyMinor: totalMonthlyMinor * 12,
    };
  }
}

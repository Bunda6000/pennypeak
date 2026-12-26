import {
  type Adjustments,
  BASELINE_MONTHS,
  compareScenario,
  forecast as runForecast,
  type Forecast,
  type ForecastInput,
  goalProgress,
  incomeInMonth,
  isFullMonth,
  monthsBetween,
  monthsEndingAt,
  readyOn,
  shiftMonth,
  usualSpending,
} from '@pennypeak/finance-engine';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type CutResponse,
  ErrorCode,
  type ForecastBasisResponse,
  type ForecastResponse,
  type ForecastTotalsResponse,
  type GoalImpactResponse,
  type ScenarioData,
  type ScenarioResponse,
} from '@pennypeak/shared';
import {
  BALANCE_CHECK_INS_REPOSITORY,
  type BalanceCheckInsRepository,
} from '../balance-check-ins/balance-check-ins.repository.js';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { GoalsService } from '../goals/goals.service.js';
import { HealthScoreService } from '../health-score/health-score.service.js';
import { INCOME_REPOSITORY, type IncomeRepository } from '../income/income.repository.js';
import {
  TRANSACTIONS_REPOSITORY,
  type TransactionsRepository,
} from '../transactions/transactions.repository.js';

interface Basis extends ForecastBasisResponse {
  input: Omit<ForecastInput, 'months'>;
  current: string;
  readyOn: string | null;
}

const toTotals = (f: Forecast): ForecastTotalsResponse => ({
  months: f.months.map((m) => ({
    month: m.month,
    incomeMinor: m.income,
    expensesMinor: m.expenses,
    netMinor: m.net,
    cumulativeNetMinor: m.cumulativeNet,
    balanceMinor: m.balance,
  })),
  totalIncomeMinor: f.totalIncome,
  totalExpensesMinor: f.totalExpenses,
  totalNetMinor: f.totalNet,
  endBalanceMinor: f.endBalance,
  averageNetMinor: f.averageNet,
});

@Injectable()
export class ForecastService {
  constructor(
    @Inject(INCOME_REPOSITORY) private readonly income: IncomeRepository,
    @Inject(TRANSACTIONS_REPOSITORY) private readonly transactions: TransactionsRepository,
    @Inject(BALANCE_CHECK_INS_REPOSITORY) private readonly checkIns: BalanceCheckInsRepository,
    private readonly goals: GoalsService,
    private readonly health: HealthScoreService,
    private readonly clock: Clock,
  ) {}

  /**
   * What the forecast stands on: the usual month's spending (average of the last complete months
   * whose spending is known, ADR-073), the salaries as entered, and the balance (last check-in plus what happened
   * since). Every number is shown to the user so the forecast can be judged.
   */
  private async basis(userId: string): Promise<Basis & { pastMonths: string[] }> {
    const today = this.clock.now().toISOString().slice(0, 10);
    const current = today.slice(0, 7);
    const previous = shiftMonth(current, -1);
    const baselineWindow = monthsEndingAt(previous, BASELINE_MONTHS);
    const checkIn = await this.checkIns.findBefore(userId, current);
    const from = checkIn ? [checkIn.month, baselineWindow[0]!].sort()[0]! : baselineWindow[0]!;

    const [sources, spent, days] = await Promise.all([
      this.income.list(userId),
      this.transactions.sumByMonth(userId, from, previous),
      this.transactions.everydayDays(userId, baselineWindow[0]!, current),
    ]);

    const withSpending = baselineWindow.filter((m) => (spent[m] ?? 0) > 0 && isFullMonth(m, days));
    const usualExpensesMinor = usualSpending(withSpending.map((m) => spent[m]!));

    let startingBalanceMinor: number | null = null;
    let startingBalanceFrom: string | null = null;
    if (checkIn) {
      startingBalanceMinor = checkIn.closingMinor;
      for (let m = shiftMonth(checkIn.month, 1); m <= previous; m = shiftMonth(m, 1)) {
        startingBalanceMinor += incomeInMonth(sources, m) - (spent[m] ?? 0);
      }
      startingBalanceFrom = checkIn.month;
    }

    return {
      current,
      readyOn: withSpending.length === 0 ? readyOn(today, days) : null,
      pastMonths: withSpending,
      basedOnMonths: withSpending,
      usualExpensesMinor,
      startingBalanceMinor,
      startingBalanceFrom,
      input: { startMonth: current, sources, usualExpensesMinor, startingBalanceMinor },
    };
  }

  private describe(b: Basis): ForecastBasisResponse {
    return {
      basedOnMonths: b.basedOnMonths,
      usualExpensesMinor: b.usualExpensesMinor,
      startingBalanceMinor: b.startingBalanceMinor,
      startingBalanceFrom: b.startingBalanceFrom,
    };
  }

  async forecast(userId: string, months: number): Promise<ForecastResponse> {
    const basis = await this.basis(userId);
    return {
      ...this.describe(basis),
      forecast: basis.readyOn ? null : toTotals(runForecast({ ...basis.input, months })),
      readyOn: basis.readyOn,
    };
  }

  async scenario(userId: string, request: ScenarioData): Promise<ScenarioResponse> {
    const basis = await this.basis(userId);
    if (basis.readyOn) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCode.Conflict,
        'A what-if needs one whole month of your spending first.',
      );
    }
    const cuts = await this.resolveCuts(userId, request, basis);
    const adjustments: Adjustments = {
      incomeChange: (request.incomeChangePercent ?? 0) / 100,
      expenseChangeMinor:
        (request.expenseChangeMinor ?? 0) - cuts.reduce((total, c) => total + c.reduceMinor, 0),
    };
    const compared = compareScenario({ ...basis.input, months: request.months }, adjustments);

    const [healthBefore, healthAfter, { goals }] = await Promise.all([
      this.health.compute(userId),
      this.health.compute(userId, adjustments),
      this.goals.list(userId),
    ]);

    const extra = Math.max(0, compared.extraPerMonthMinor);
    const impacts: GoalImpactResponse[] = goals
      .filter((g) => g.kind !== 'monthly' && g.targetMinor !== null && g.status !== 'done')
      .map((g) => {
        const after = goalProgress({
          kind: g.kind,
          targetMinor: g.targetMinor,
          targetMonth: g.targetMonth,
          monthlyMinor: null,
          savedMinor: g.savedMinor,
          recentPaceMinor: g.paceMinor + extra,
          currentMonth: basis.current,
        });
        const before = g.completionMonth;
        const scenarioMonth = after.completionMonth;
        return {
          goalId: g.id,
          name: g.name,
          baselineCompletionMonth: before,
          scenarioCompletionMonth: scenarioMonth,
          monthsSooner:
            before !== null && scenarioMonth !== null ? monthsBetween(scenarioMonth, before) : null,
        };
      });

    return {
      ...this.describe(basis),
      baseline: toTotals(compared.baseline),
      scenario: toTotals(compared.scenario),
      extraSavedMinor: compared.extraSavedMinor,
      extraPerMonthMinor: compared.extraPerMonthMinor,
      cuts,
      goals: impacts,
      healthBefore,
      healthAfter,
    };
  }

  /** Each cut must name a category that is spent in and not cut by more than its usual cost. */
  private async resolveCuts(
    userId: string,
    request: ScenarioData,
    basis: Basis & { pastMonths: string[] },
  ): Promise<CutResponse[]> {
    const wanted = request.cuts ?? [];
    if (wanted.length === 0) return [];
    if (new Set(wanted.map((c) => c.categoryId)).size !== wanted.length) {
      throw badCuts('Each category can be cut only once');
    }
    const months = basis.pastMonths;
    const perMonth = await Promise.all(
      months.map((m) => this.transactions.sumByCategory(userId, m)),
    );
    const usual = new Map<string, { name: string; total: number }>();
    for (const rows of perMonth) {
      for (const row of rows) {
        const entry = usual.get(row.categoryId) ?? { name: row.categoryName, total: 0 };
        entry.total += row.amountMinor;
        usual.set(row.categoryId, entry);
      }
    }
    return wanted.map((cut) => {
      const entry = usual.get(cut.categoryId);
      const usualMinor = entry ? Math.round(entry.total / Math.max(1, months.length)) : 0;
      if (!entry) throw badCuts('You have not spent anything in that category recently');
      if (cut.reduceMinor > usualMinor) {
        throw badCuts(`${entry.name} usually costs ${usualMinor} a month; you cannot cut more`);
      }
      return {
        categoryId: cut.categoryId,
        categoryName: entry.name,
        reduceMinor: cut.reduceMinor,
        usualMinor,
      };
    });
  }
}

const badCuts = (message: string) =>
  new ApiException(HttpStatus.BAD_REQUEST, ErrorCode.ValidationFailed, 'Some fields are invalid.', {
    cuts: message,
  });

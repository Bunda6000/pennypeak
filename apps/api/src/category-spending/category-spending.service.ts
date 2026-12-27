import {
  categoryViews,
  incomeInMonth,
  isFullMonth,
  MAX_UNSORTED_SHARE,
  readyOn,
  shiftMonth,
  suggestLimit,
  USUAL_WINDOW,
  usualMonths,
  usualRest,
  type CategoryRow,
} from '@pennypeak/finance-engine';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type CategoryHistoryResponse,
  type CategorySpendingResponse,
  ErrorCode,
  type MonthSpendingResponse,
  UNSORTED_CATEGORY,
} from '@pennypeak/shared';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { deviceDay } from '../common/device-day.js';
import { INCOME_REPOSITORY, type IncomeRepository } from '../income/income.repository.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  SHEET_NOTE,
  TRANSACTIONS_REPOSITORY,
  type TransactionsRepository,
} from '../transactions/transactions.repository.js';

const HISTORY = 5;
const firstDay = (month: string) => new Date(`${month}-01T00:00:00.000Z`);
const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** Everyday spending of the months around one, sorted into what each part of the screen needs. */
interface Spending {
  rows: CategoryRow[];
  names: Map<string, string>;
  unsorted: Map<string, number>;
  unsortedCategoryId: string | null;
  bills: Map<string, number>;
  /** What is not sorted, day by day. */
  unsortedRows: CategoryRow[];
  /** "month category" with a part from a sorted week. */
  about: Set<string>;
}

/** What the money goes on, against the usual and the limits (ADR-075). The maths is in the engine. */
@Injectable()
export class CategorySpendingService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(INCOME_REPOSITORY) private readonly income: IncomeRepository,
    @Inject(TRANSACTIONS_REPOSITORY) private readonly transactions: TransactionsRepository,
    private readonly clock: Clock,
  ) {}

  async month(userId: string, month?: string, today?: string): Promise<MonthSpendingResponse> {
    return (await this.work(userId, month, today)).view;
  }

  /** One category through the months. Not found when it is not this person's. */
  async category(
    userId: string,
    categoryId: string,
    today?: string,
  ): Promise<CategoryHistoryResponse> {
    const known = await this.owned(userId, categoryId);
    const { view, spending, incomeMinor } = await this.work(userId, undefined, today);
    const category: CategorySpendingResponse = view.categories.find(
      (c) => c.categoryId === categoryId,
    ) ?? {
      categoryId,
      categoryName: known.name,
      spentMinor: 0,
      usualByNowMinor: null,
      usualMonthMinor: null,
      state: null,
      limitMinor: null,
      limitState: null,
      about: false,
    };
    const totalOf = (month: string) =>
      spending.rows
        .filter((r) => r.categoryId === categoryId && r.day.startsWith(`${month}-`))
        .reduce((sum, r) => sum + r.amountMinor, 0);
    const months = Array.from({ length: HISTORY + 1 }, (_, i) =>
      shiftMonth(view.month, i - HISTORY),
    ).map((month) => ({ month, amountMinor: totalOf(month) }));
    return {
      category,
      month: view.month,
      day: view.day,
      daysInMonth: view.daysInMonth,
      months,
      suggestedLimitMinor:
        category.limitMinor === null
          ? suggestLimit(
              category.usualMonthMinor,
              months.slice(0, -1).map((m) => m.amountMinor),
              incomeMinor,
            )
          : null,
    };
  }

  async setLimit(
    userId: string,
    categoryId: string,
    limitMinor: number | null,
    today?: string,
  ): Promise<CategoryHistoryResponse> {
    const category = await this.owned(userId, categoryId);
    if (limitMinor === null) {
      await this.prisma.categoryLimit.deleteMany({ where: { userId, categoryId } });
    } else {
      if (category.name === UNSORTED_CATEGORY || (await this.isBill(userId, categoryId))) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCode.Conflict,
          'Only everyday categories can have a limit.',
        );
      }
      await this.prisma.categoryLimit.upsert({
        where: { userId_categoryId: { userId, categoryId } },
        create: { userId, categoryId, limitMinor },
        // One notification a month per category, also after a new amount (ADR-076).
        update: { limitMinor },
      });
      // Set while already past it: the person has just seen that, so no notification says it again.
      const { view } = await this.work(userId, undefined, today);
      if (view.categories.find((c) => c.categoryId === categoryId)?.limitState === 'over') {
        await this.prisma.categoryLimit.updateMany({
          where: { userId, categoryId },
          data: { warnedMonth: view.month },
        });
      }
    }
    return this.category(userId, categoryId, today);
  }

  private async owned(userId: string, categoryId: string): Promise<{ name: string }> {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, userId },
      select: { name: true },
    });
    if (!category) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'Category not found.');
    }
    return category;
  }

  private async isBill(userId: string, categoryId: string): Promise<boolean> {
    return (await this.prisma.obligation.count({ where: { userId, categoryId } })) > 0;
  }

  private async work(userId: string, asked?: string, today?: string) {
    const now = deviceDay(this.clock.now(), today);
    const current = now.slice(0, 7);
    const month = asked && asked < current ? asked : current;
    const day = month === current ? Number(now.slice(8)) : daysIn(month);
    const from = shiftMonth(month, -USUAL_WINDOW);

    const [spending, sources, days, limits] = await Promise.all([
      this.spending(userId, from, month),
      this.income.list(userId),
      this.transactions.everydayDays(userId, from, current),
      this.prisma.categoryLimit.findMany({ where: { userId } }),
    ]);
    const incomeMinor = incomeInMonth(sources, month);
    const sortedIn = (m: string) =>
      spending.rows
        .filter((r) => r.day.startsWith(`${m}-`))
        .reduce((sum, r) => sum + r.amountMinor, 0);
    const baseMonths = usualMonths(month, (m) => {
      const unsorted = spending.unsorted.get(m) ?? 0;
      const all = unsorted + sortedIn(m);
      return isFullMonth(m, days) && all > 0 && unsorted / all <= MAX_UNSORTED_SHARE;
    });
    const unsortedMinor = spending.unsorted.get(month) ?? 0;
    const anyFull = Array.from({ length: USUAL_WINDOW }, (_, i) => shiftMonth(month, -i - 1)).some(
      (m) => isFullMonth(m, days),
    );
    const view: MonthSpendingResponse = {
      month,
      day,
      daysInMonth: daysIn(month),
      everydayMinor: sortedIn(month) + unsortedMinor,
      unsortedMinor,
      unsortedCategoryId: unsortedMinor > 0 ? spending.unsortedCategoryId : null,
      billsMinor: spending.bills.get(month) ?? 0,
      usualFrom: baseMonths,
      readyOn: baseMonths.length === 0 && !anyFull && month === current ? readyOn(now, days) : null,
      categories: categoryViews({
        rows: spending.rows,
        month,
        day,
        baseMonths,
        incomeMinor,
        limits: Object.fromEntries(limits.map((l) => [l.categoryId, Number(l.limitMinor)])),
      }).map((v) => ({
        ...v,
        categoryName: spending.names.get(v.categoryId) ?? '',
        about: spending.about.has(`${month} ${v.categoryId}`),
      })),
      usualRestMinor: usualRest(
        [...spending.rows, ...spending.unsortedRows],
        month,
        day,
        baseMonths,
      ),
    };
    return { view, spending, incomeMinor };
  }

  /**
   * Bills are not everyday spending: neither what paid one, nor anything else in a category that a
   * recurring bill or a loan uses.
   */
  private async spending(userId: string, from: string, to: string): Promise<Spending> {
    const [transactions, obligations, limits] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { userId, occurredOn: { gte: firstDay(from), lt: firstDay(shiftMonth(to, 1)) } },
        select: {
          kind: true,
          amountMinor: true,
          occurredOn: true,
          note: true,
          categoryId: true,
          category: { select: { name: true } },
          bill: { select: { id: true } },
        },
      }),
      this.prisma.obligation.findMany({ where: { userId }, select: { categoryId: true } }),
      this.prisma.categoryLimit.findMany({
        where: { userId },
        select: { categoryId: true, category: { select: { name: true } } },
      }),
    ]);
    const billCategories = new Set(obligations.map((o) => o.categoryId));
    const result: Spending = {
      rows: [],
      names: new Map(limits.map((l) => [l.categoryId, l.category.name])),
      unsorted: new Map(),
      unsortedCategoryId: null,
      bills: new Map(),
      unsortedRows: [],
      about: new Set(),
    };
    const add = (map: Map<string, number>, key: string, amount: number) =>
      map.set(key, (map.get(key) ?? 0) + amount);
    for (const t of transactions) {
      const day = t.occurredOn.toISOString().slice(0, 10);
      const amountMinor = Number(t.amountMinor);
      if (t.bill || billCategories.has(t.categoryId)) {
        add(result.bills, day.slice(0, 7), amountMinor);
      } else if (t.kind === 'estimate' || t.category.name === UNSORTED_CATEGORY) {
        add(result.unsorted, day.slice(0, 7), amountMinor);
        result.unsortedCategoryId = t.categoryId;
        result.unsortedRows.push({ categoryId: t.categoryId, day, amountMinor, sheet: false });
      } else {
        result.names.set(t.categoryId, t.category.name);
        if (t.kind === 'weekly') result.about.add(`${day.slice(0, 7)} ${t.categoryId}`);
        result.rows.push({
          categoryId: t.categoryId,
          day,
          amountMinor,
          sheet: t.note?.startsWith(SHEET_NOTE) ?? false,
        });
      }
    }
    return result;
  }
}

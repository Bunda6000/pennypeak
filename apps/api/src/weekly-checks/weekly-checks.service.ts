import {
  addDaysTo,
  type IncomeArrival,
  incomeArrivals,
  KEPT_WEEKS,
  moneyOut,
  nextSunday,
  suggestSplit,
  weeklyCheckDue,
} from '@pennypeak/finance-engine';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ErrorCode,
  type SaveWeeklyCheckData,
  type SaveWeeklyCheckResponse,
  type SortWeekData,
  UNSORTED_CATEGORY,
  type WeeklyCheckResponse,
  type WeeklyResult,
  type WeeksToSortResponse,
  type WeekToSort,
} from '@pennypeak/shared';
import { DEFAULT_CATEGORY_GROUPS } from '../categories/categories.seed.js';
import {
  CATEGORIES_REPOSITORY,
  type CategoriesRepository,
} from '../categories/categories.repository.js';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { deviceDay } from '../common/device-day.js';
import { INCOME_REPOSITORY, type IncomeRepository } from '../income/income.repository.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { inPeriod, keepSplit, type Period, rebalanceWeeks } from './weekly-spending.js';

const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const toDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
const total = (rows: readonly { amountMinor: number }[]) =>
  rows.reduce((sum, row) => sum + row.amountMinor, 0);

/** Interest or a rounded balance: a difference up to this share of the balance is not asked about. */
const SMALL_SHARE = 0.01;
/** A salary this many days before its pay day can already be in the account. */
const EARLY_DAYS = 7;
/** How many weeks back "Sort it" goes; nobody remembers more. */
const WEEKS_TO_SORT = 4;
/** Offered before anything is known about the person, by their default names. */
const COMMON = ['Groceries', 'Restaurants', 'Fuel', 'Clothing', 'Pharmacy'];
const RECENT_DAYS = 90;

@Injectable()
export class WeeklyChecksService {
  private readonly logger = new Logger(WeeklyChecksService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(INCOME_REPOSITORY) private readonly income: IncomeRepository,
    @Inject(CATEGORIES_REPOSITORY) private readonly categories: CategoriesRepository,
    private readonly clock: Clock,
  ) {}

  async status(userId: string, today?: string): Promise<WeeklyCheckResponse> {
    const day = deviceDay(this.clock.now(), today);
    const last = await this.prisma.weeklyCheck.findFirst({
      where: { userId },
      orderBy: { day: 'desc' },
    });
    return {
      ...weeklyCheckDue(day, last ? dayOf(last.day) : null),
      last: last && { day: dayOf(last.day), balanceMinor: Number(last.balanceMinor) },
      result: last?.fromDay ? await this.result(userId, last) : null,
      nextOn: nextSunday(day),
    };
  }

  /** Saves the balance, or asks the one thing that is needed to understand it. */
  async save(userId: string, input: SaveWeeklyCheckData): Promise<SaveWeeklyCheckResponse> {
    const now = this.clock.now();
    const today = deviceDay(now, input.today);
    const latest = await this.prisma.weeklyCheck.findFirst({
      where: { userId },
      orderBy: { day: 'desc' },
    });
    // A second check on one day replaces the first. Correcting keeps the day and the moment.
    const correcting = latest !== null && (input.change === true || dayOf(latest.day) > today);
    const day = correcting ? dayOf(latest.day) : today;
    const takenAt = correcting ? latest.takenAt : now;
    const before = await this.prisma.weeklyCheck.findFirst({
      where: { userId, day: { lt: toDate(day) } },
      orderBy: { day: 'desc' },
    });
    const base = { takenAt, balanceMinor: input.balanceMinor };

    if (!before || !weeklyCheckDue(day, dayOf(before.day)).active) {
      await this.store(userId, day, {
        ...base,
        fromDay: null,
        fromAt: null,
        openingMinor: 0,
        incomeMinor: 0,
        otherMinor: 0,
        goalsMinor: 0,
        carryMinor: 0,
        outMinor: null,
      });
      return { status: 'saved', check: await this.status(userId, input.today) };
    }

    const period: Period = { fromDay: dayOf(before.day), fromAt: before.takenAt, day, takenAt };
    const [sources, bills, contributions, user] = await Promise.all([
      this.income.list(userId),
      this.billsPaid(userId, period),
      this.prisma.goalContribution.findMany({
        where: { userId, occurredOn: { gte: before.day, lte: toDate(day) } },
      }),
      this.prisma.user.findUnique({ where: { id: userId }, select: { goalsInAccount: true } }),
    ]);
    const arrivals = incomeArrivals(sources, period.fromDay, day);
    const putAside = contributions
      .filter((c) => inPeriod(c, period))
      .reduce((sum, c) => sum + Number(c.amountMinor), 0);

    const goalsInAccount = input.goalsInAccount ?? user?.goalsInAccount ?? null;
    if (putAside !== 0 && goalsInAccount === null) {
      return { status: 'ask', question: { kind: 'goals', amountMinor: Math.abs(putAside) } };
    }

    const week = {
      openingMinor: Number(before.balanceMinor) + Number(before.carryMinor),
      incomeMinor: total(arrivals),
      otherMinor: 0,
      goalsMinor: goalsInAccount ? 0 : putAside,
      closingMinor: input.balanceMinor,
      carryMinor: 0,
    };
    let explained = true;
    const spent = moneyOut(week) - total(bills);

    if (spent < 0) {
      const excess = -spent;
      const early = this.early(incomeArrivals(sources, day, addDaysTo(day, EARLY_DAYS)), excess);
      const reason = input.reason;
      const bill = reason?.kind === 'bill' ? bills.find((b) => b.id === reason.id) : undefined;
      if (reason?.kind === 'money' && reason.amountMinor >= excess) {
        week.otherMinor = reason.amountMinor;
      } else if (bill && bill.amountMinor >= excess) {
        week.carryMinor = -bill.amountMinor;
      } else if (reason?.kind === 'early' && early) {
        week.carryMinor = -early.amountMinor;
      } else if (reason?.kind === 'unknown') {
        explained = false;
      } else if (excess > Math.abs(input.balanceMinor) * SMALL_SHARE) {
        return {
          status: 'ask',
          question: {
            kind: 'more',
            excessMinor: excess,
            bills: bills.filter((b) => b.amountMinor >= excess).slice(0, 3),
            early: early && { name: early.name, amountMinor: early.amountMinor },
          },
        };
      } else {
        week.otherMinor = excess;
      }
    } else if (week.incomeMinor > 0 && spent >= week.incomeMinor) {
      // As much gone as came in: most likely the salary is late, not spent in a few days.
      if (input.salaryArrived === undefined) {
        const biggest = [...arrivals].sort((a, b) => b.amountMinor - a.amountMinor)[0]!;
        return {
          status: 'ask',
          question: { kind: 'salary', name: biggest.name, amountMinor: week.incomeMinor },
        };
      }
      if (!input.salaryArrived) week.carryMinor = week.incomeMinor;
    }

    if (input.goalsInAccount !== undefined) {
      await this.prisma.user.updateMany({
        where: { id: userId },
        data: { goalsInAccount: input.goalsInAccount },
      });
    }
    await this.store(userId, day, {
      ...base,
      fromDay: before.day,
      fromAt: before.takenAt,
      openingMinor: week.openingMinor,
      incomeMinor: week.incomeMinor,
      otherMinor: week.otherMinor,
      goalsMinor: week.goalsMinor,
      carryMinor: week.carryMinor,
      outMinor: explained ? moneyOut(week) : null,
    });
    return { status: 'saved', check: await this.status(userId, input.today) };
  }

  /** The weeks that are not sorted yet, each with a split to start from (ADR-076). */
  async toSort(userId: string): Promise<WeeksToSortResponse> {
    const checks = await this.prisma.weeklyCheck.findMany({
      where: { userId, outMinor: { not: null } },
      orderBy: { day: 'desc' },
      take: WEEKS_TO_SORT,
    });
    const { categories, common } = await this.choices(userId);
    const weeks: WeekToSort[] = [];
    for (const check of checks) {
      const { totalMinor, unsortedMinor } = await this.weekly(userId, check);
      // Sorted before, and most of it has a category: done.
      if (totalMinor <= 0 || (check.sortKept !== null && unsortedMinor * 2 <= totalMinor)) continue;
      weeks.push({
        fromDay: dayOf(check.fromDay!),
        day: dayOf(check.day),
        totalMinor,
        knownMinor: await this.addedByHand(userId, check),
        ...(await this.start(userId, check.day, totalMinor, categories)),
      });
    }
    return { weeks, common, categories };
  }

  async sort(userId: string, input: SortWeekData): Promise<WeeksToSortResponse> {
    const check = await this.prisma.weeklyCheck.findFirst({
      where: { userId, day: toDate(input.day), outMinor: { not: null } },
    });
    if (!check) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'Week not found.');
    }
    const { categories } = await this.choices(userId);
    const { totalMinor } = await this.weekly(userId, check);
    if (!input.split.every((part) => categories.some((c) => c.id === part.categoryId))) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'Category not found.');
    }
    if (total(input.split) > totalMinor) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCode.Conflict,
        'That is more than was spent this week.',
      );
    }
    const suggested = await this.start(userId, check.day, totalMinor, categories);
    const amount = new Map(input.split.map((part) => [part.categoryId, part.amountMinor]));
    const offered = suggested.split.filter((part) => part.amountMinor > 0);
    const kept =
      suggested.start === 'last' &&
      offered.length === input.split.length &&
      offered.every((part) => amount.get(part.categoryId) === part.amountMinor);
    await this.prisma.$transaction(async (tx) => {
      await keepSplit(tx, userId, check, input.split, kept);
      await rebalanceWeeks(tx, userId);
    });
    return this.toSort(userId);
  }

  private async addedByHand(
    userId: string,
    check: { fromDay: Date | null; fromAt: Date | null; day: Date; takenAt: Date },
  ): Promise<number> {
    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        kind: { notIn: ['weekly', 'estimate'] },
        bill: { is: null },
        occurredOn: { gte: check.fromDay!, lte: check.day },
      },
      select: { amountMinor: true, occurredOn: true, createdAt: true },
    });
    const period: Period = {
      fromDay: dayOf(check.fromDay!),
      fromAt: check.fromAt!,
      day: dayOf(check.day),
      takenAt: check.takenAt,
    };
    return rows
      .filter((row) => inPeriod(row, period))
      .reduce((sum, row) => sum + Number(row.amountMinor), 0);
  }

  /** A week's own expenses: all of them, and the part without a category. */
  private async weekly(userId: string, check: { fromDay: Date | null; day: Date }) {
    const rows = await this.prisma.transaction.findMany({
      where: { userId, kind: 'weekly', occurredOn: { gt: check.fromDay!, lte: check.day } },
      select: { amountMinor: true, category: { select: { name: true } } },
    });
    const sum = (list: typeof rows) => list.reduce((all, row) => all + Number(row.amountMinor), 0);
    return {
      totalMinor: sum(rows),
      unsortedMinor: sum(rows.filter((row) => row.category.name === UNSORTED_CATEGORY)),
    };
  }

  /** The split a week starts from: like the last sorted one, unless that was only ever kept. */
  private async start(
    userId: string,
    day: Date,
    totalMinor: number,
    categories: WeeksToSortResponse['categories'],
  ): Promise<Pick<WeekToSort, 'start' | 'split'>> {
    const sorted = await this.prisma.weeklyCheck.findMany({
      where: { userId, sortKept: { not: null }, outMinor: { not: null }, day: { not: day } },
      orderBy: { day: 'desc' },
      take: KEPT_WEEKS,
      include: { splits: { orderBy: { amountMinor: 'desc' } } },
    });
    const last =
      sorted.find((check) => check.splits.length > 0) ??
      (await this.prisma.weeklyCheck.findFirst({
        where: { userId, outMinor: { not: null }, day: { not: day }, splits: { some: {} } },
        orderBy: { day: 'desc' },
        include: { splits: { orderBy: { amountMinor: 'desc' } } },
      }));
    if (!last) return { start: 'first', split: [] };
    const parts = last.splits
      .filter((part) => categories.some((c) => c.id === part.categoryId))
      .map((part) => ({ categoryId: part.categoryId, amountMinor: Number(part.amountMinor) }));
    if (sorted.length === KEPT_WEEKS && sorted.every((check) => check.sortKept)) {
      return { start: 'ask', split: parts.map((part) => ({ ...part, amountMinor: 0 })) };
    }
    const { unsortedMinor } = await this.weekly(userId, last);
    return {
      start: 'last',
      split: suggestSplit(parts, total(parts) + unsortedMinor, totalMinor),
    };
  }

  private async choices(
    userId: string,
  ): Promise<Pick<WeeksToSortResponse, 'categories' | 'common'>> {
    const since = new Date(this.clock.now().getTime() - RECENT_DAYS * 86_400_000);
    const [all, obligations, used] = await Promise.all([
      this.prisma.category.findMany({
        where: { userId, archivedAt: null, name: { not: UNSORTED_CATEGORY } },
        orderBy: [{ group: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
        select: { id: true, name: true, group: { select: { name: true } } },
      }),
      this.prisma.obligation.findMany({ where: { userId }, select: { categoryId: true } }),
      this.prisma.transaction.groupBy({
        by: ['categoryId'],
        where: { userId, occurredOn: { gte: since } },
        _sum: { amountMinor: true },
        orderBy: { _sum: { amountMinor: 'desc' } },
      }),
    ]);
    const bills = new Set(obligations.map((o) => o.categoryId));
    const categories = all
      .filter((c) => !bills.has(c.id))
      .map((c) => ({ id: c.id, name: c.name, group: c.group.name }));
    const known = new Set(categories.map((c) => c.id));
    const usual = COMMON.flatMap((name) => categories.find((c) => c.name === name)?.id ?? []);
    return {
      categories,
      common: [
        ...new Set([...used.map((u) => u.categoryId).filter((id) => known.has(id)), ...usual]),
      ].slice(0, COMMON.length),
    };
  }

  private early(arrivals: IncomeArrival[], excess: number): IncomeArrival | null {
    return arrivals.find((a) => a.amountMinor >= excess) ?? null;
  }

  private async store(
    userId: string,
    day: string,
    data: {
      takenAt: Date;
      balanceMinor: number;
      fromDay: Date | null;
      fromAt: Date | null;
      openingMinor: number;
      incomeMinor: number;
      otherMinor: number;
      goalsMinor: number;
      carryMinor: number;
      outMinor: number | null;
    },
  ): Promise<void> {
    if (await this.categories.needsSeeding(userId)) {
      await this.categories.seedDefaultsOnce(userId, DEFAULT_CATEGORY_GROUPS, this.clock.now());
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.weeklyCheck.upsert({
        where: { userId_day: { userId, day: toDate(day) } },
        create: { userId, day: toDate(day), ...data },
        update: data,
      });
      if (data.outMinor === null && data.fromDay) {
        await tx.transaction.deleteMany({
          where: {
            userId,
            kind: 'weekly',
            occurredOn: { gt: data.fromDay, lte: toDate(day) },
          },
        });
      }
      await rebalanceWeeks(tx, userId);
    });
    this.logger.log('Weekly check saved');
  }

  private async billsPaid(userId: string, period: Period) {
    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        occurredOn: { gte: toDate(period.fromDay), lte: toDate(period.day) },
        bill: { isNot: null },
      },
      include: { bill: { select: { id: true, obligation: { select: { name: true } } } } },
      orderBy: { amountMinor: 'desc' },
    });
    return rows
      .filter((row) => inPeriod(row, period))
      .map((row) => ({
        id: row.bill!.id,
        name: row.bill!.obligation.name,
        amountMinor: Number(row.amountMinor),
      }));
  }

  private async result(
    userId: string,
    check: NonNullable<Awaited<ReturnType<PrismaService['weeklyCheck']['findFirst']>>>,
  ): Promise<WeeklyResult> {
    const period: Period = {
      fromDay: dayOf(check.fromDay!),
      fromAt: check.fromAt!,
      day: dayOf(check.day),
      takenAt: check.takenAt,
    };
    const [bills, weekly] = await Promise.all([
      this.billsPaid(userId, period),
      this.prisma.transaction.aggregate({
        _sum: { amountMinor: true },
        where: { userId, kind: 'weekly', occurredOn: { gt: check.fromDay!, lte: check.day } },
      }),
    ]);
    const week = {
      openingMinor: Number(check.openingMinor),
      incomeMinor: Number(check.incomeMinor),
      otherMinor: Number(check.otherMinor),
      goalsMinor: Number(check.goalsMinor),
      closingMinor: Number(check.balanceMinor),
      carryMinor: Number(check.carryMinor),
    };
    const out = check.outMinor === null ? null : Number(check.outMinor);
    return {
      fromDay: period.fromDay,
      day: period.day,
      ...week,
      bills: bills.map(({ name, amountMinor }) => ({ name, amountMinor })),
      correctionMinor: out === null ? 0 : out - moneyOut(week),
      spentMinor: out === null ? null : Math.max(0, out - total(bills)),
      unsortedMinor: Number(weekly._sum.amountMinor ?? 0),
    };
  }
}

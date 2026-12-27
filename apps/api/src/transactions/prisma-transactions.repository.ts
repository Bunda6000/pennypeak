import type { SpendingDay } from '@pennypeak/finance-engine';
import { Injectable } from '@nestjs/common';
import type {
  CategoryTotalResponse,
  GroupMonthTotal,
  TransactionKind,
  TransactionResponse,
} from '@pennypeak/shared';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  correctWeek,
  forgetWeek,
  rebalanceWeeks,
  splitFromExpenses,
  unsortedCategory,
} from '../weekly-checks/weekly-spending.js';
import {
  type NewTransaction,
  SHEET_NOTE,
  type TransactionChange,
  TransactionInUseError,
  type TransactionsRepository,
} from './transactions.repository.js';

const select = {
  id: true,
  kind: true,
  categoryId: true,
  amountMinor: true,
  occurredOn: true,
  note: true,
  category: { select: { name: true } },
  bill: { select: { id: true } },
} as const;

interface Row {
  id: string;
  kind: TransactionKind;
  categoryId: string;
  amountMinor: bigint;
  occurredOn: Date;
  note: string | null;
  category: { name: string };
  bill: { id: string } | null;
}

const toResponse = (row: Row): TransactionResponse => ({
  id: row.id,
  kind: row.kind,
  categoryId: row.categoryId,
  categoryName: row.category.name,
  amountMinor: Number(row.amountMinor),
  // A DATE column comes back as midnight UTC, so the first 10 characters are the calendar day.
  occurredOn: row.occurredOn.toISOString().slice(0, 10),
  note: row.note,
  billId: row.bill?.id ?? null,
});

const newestFirst = [{ occurredOn: 'desc' }, { createdAt: 'desc' }] as const;

/** First day of the month and of the next one, as midnight UTC. `month` is "YYYY-MM". */
function monthRange(month: string): { from: Date; to: Date } {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1;
  return { from: new Date(Date.UTC(year, index, 1)), to: new Date(Date.UTC(year, index + 1, 1)) };
}

@Injectable()
export class PrismaTransactionsRepository implements TransactionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, input: NewTransaction): Promise<TransactionResponse> {
    const row = await this.prisma.transaction.create({
      data: {
        id: randomUUID(),
        userId,
        kind: input.kind,
        categoryId:
          input.kind === 'estimate'
            ? await unsortedCategory(this.prisma, userId)
            : input.categoryId,
        amountMinor: input.amountMinor,
        occurredOn: new Date(`${input.occurredOn}T00:00:00.000Z`),
        note: input.note,
      },
      select,
    });
    await rebalanceWeeks(this.prisma, userId);
    return toResponse(row);
  }

  async listRecent(userId: string, limit: number): Promise<TransactionResponse[]> {
    const rows = await this.prisma.transaction.findMany({
      where: { userId },
      orderBy: [...newestFirst],
      take: limit,
      select,
    });
    return rows.map(toResponse);
  }

  async listAll(userId: string): Promise<TransactionResponse[]> {
    const rows = await this.prisma.transaction.findMany({
      where: { userId },
      orderBy: [...newestFirst],
      select,
    });
    return rows.map(toResponse);
  }

  async listMonth(
    userId: string,
    month: string,
    categoryIds?: readonly string[],
  ): Promise<TransactionResponse[]> {
    const { from, to } = monthRange(month);
    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        occurredOn: { gte: from, lt: to },
        ...(categoryIds && categoryIds.length > 0 ? { categoryId: { in: [...categoryIds] } } : {}),
      },
      orderBy: [...newestFirst],
      select,
    });
    return rows.map(toResponse);
  }

  async sumMonth(userId: string, month: string): Promise<number> {
    const { from, to } = monthRange(month);
    const result = await this.prisma.transaction.aggregate({
      _sum: { amountMinor: true },
      where: { userId, occurredOn: { gte: from, lt: to } },
    });
    return Number(result._sum.amountMinor ?? 0);
  }

  async sumByCategory(userId: string, month: string): Promise<CategoryTotalResponse[]> {
    const { from, to } = monthRange(month);
    const totals = await this.prisma.transaction.groupBy({
      by: ['categoryId'],
      _sum: { amountMinor: true },
      where: { userId, occurredOn: { gte: from, lt: to } },
    });
    if (totals.length === 0) return [];
    const categories = await this.prisma.category.findMany({
      where: { userId, id: { in: totals.map((t) => t.categoryId) } },
      select: { id: true, name: true, group: { select: { id: true, name: true } } },
    });
    const byId = new Map(categories.map((c) => [c.id, c]));
    return totals
      .flatMap((total) => {
        const category = byId.get(total.categoryId);
        const amountMinor = Number(total._sum.amountMinor ?? 0);
        if (!category || amountMinor <= 0) return [];
        return [
          {
            categoryId: category.id,
            categoryName: category.name,
            groupId: category.group.id,
            groupName: category.group.name,
            amountMinor,
          },
        ];
      })
      .sort(
        (a, b) => b.amountMinor - a.amountMinor || a.categoryName.localeCompare(b.categoryName),
      );
  }

  async listBiggest(userId: string, month: string, limit: number): Promise<TransactionResponse[]> {
    const { from, to } = monthRange(month);
    const rows = await this.prisma.transaction.findMany({
      where: { userId, occurredOn: { gte: from, lt: to } },
      orderBy: [{ amountMinor: 'desc' }, ...newestFirst],
      take: limit,
      select,
    });
    return rows.map(toResponse);
  }

  async sumByGroupAndMonth(
    userId: string,
    fromMonth: string,
    toMonth: string,
  ): Promise<GroupMonthTotal[]> {
    const days = await this.prisma.transaction.groupBy({
      by: ['categoryId', 'occurredOn'],
      _sum: { amountMinor: true },
      where: {
        userId,
        occurredOn: { gte: monthRange(fromMonth).from, lt: monthRange(toMonth).to },
      },
    });
    if (days.length === 0) return [];
    const categories = await this.prisma.category.findMany({
      where: { userId, id: { in: [...new Set(days.map((d) => d.categoryId))] } },
      select: { id: true, group: { select: { id: true, name: true } } },
    });
    const groupOf = new Map(categories.map((c) => [c.id, c.group]));
    const totals = new Map<string, GroupMonthTotal>();
    for (const day of days) {
      const group = groupOf.get(day.categoryId);
      const amountMinor = Number(day._sum.amountMinor ?? 0);
      if (!group || amountMinor <= 0) continue;
      const month = day.occurredOn.toISOString().slice(0, 7);
      const key = `${group.id}|${month}`;
      const known = totals.get(key);
      totals.set(key, {
        month,
        groupId: group.id,
        groupName: group.name,
        amountMinor: (known?.amountMinor ?? 0) + amountMinor,
      });
    }
    return [...totals.values()];
  }

  async sumByMonth(
    userId: string,
    fromMonth: string,
    toMonth: string,
  ): Promise<Record<string, number>> {
    const days = await this.prisma.transaction.groupBy({
      by: ['occurredOn'],
      _sum: { amountMinor: true },
      where: {
        userId,
        occurredOn: { gte: monthRange(fromMonth).from, lt: monthRange(toMonth).to },
      },
    });
    const result: Record<string, number> = {};
    for (const day of days) {
      const month = day.occurredOn.toISOString().slice(0, 7);
      result[month] = (result[month] ?? 0) + Number(day._sum.amountMinor ?? 0);
    }
    return result;
  }

  async everydayDays(userId: string, fromMonth: string, toMonth: string): Promise<SpendingDay[]> {
    const where = {
      userId,
      occurredOn: { gte: monthRange(fromMonth).from, lt: monthRange(toMonth).to },
      bill: { is: null },
    };
    const [days, sheet, weeks] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['occurredOn', 'kind'],
        where: { ...where, kind: { not: 'weekly' } },
      }),
      this.prisma.transaction.groupBy({
        by: ['occurredOn'],
        where: { ...where, note: { startsWith: SHEET_NOTE } },
      }),
      // From the checks, not from their expenses: a week can be known and have nothing unsorted.
      this.prisma.weeklyCheck.findMany({
        where: {
          userId,
          outMinor: { not: null },
          day: { gte: where.occurredOn.gte },
          fromDay: { lt: where.occurredOn.lt },
        },
        select: { day: true, fromDay: true },
      }),
    ]);
    const day = (date: Date) => date.toISOString().slice(0, 10);
    return [
      ...days.map((row) => ({
        day: day(row.occurredOn),
        source: row.kind === 'estimate' ? ('estimate' as const) : ('entry' as const),
      })),
      ...sheet.map((row) => ({ day: day(row.occurredOn), source: 'sheet' as const })),
      ...weeks.map((w) => ({ day: day(w.day), from: day(w.fromDay!), source: 'week' as const })),
    ];
  }

  async find(userId: string, id: string): Promise<TransactionResponse | null> {
    const row = await this.prisma.transaction.findFirst({ where: { id, userId }, select });
    return row ? toResponse(row) : null;
  }

  async update(
    userId: string,
    id: string,
    change: TransactionChange,
  ): Promise<TransactionResponse | null> {
    const before = await this.prisma.transaction.findFirst({ where: { id, userId } });
    if (!before) return null;
    const weekly = before.kind === 'weekly';
    const { count } = await this.prisma.transaction.updateMany({
      where: { id, userId },
      data: {
        ...(change.categoryId !== undefined ? { categoryId: change.categoryId } : {}),
        ...(change.amountMinor !== undefined ? { amountMinor: change.amountMinor } : {}),
        // A week's expense stands for its whole week, so it stays on its day.
        ...(change.occurredOn !== undefined && !weekly
          ? { occurredOn: new Date(`${change.occurredOn}T00:00:00.000Z`) }
          : {}),
        ...(change.note !== undefined ? { note: change.note } : {}),
      },
    });
    if (count === 0) return null;
    if (weekly && change.amountMinor !== undefined) {
      const by = change.amountMinor - Number(before.amountMinor);
      await correctWeek(this.prisma, userId, before.occurredOn, by);
    }
    if (weekly && (change.amountMinor !== undefined || change.categoryId !== undefined)) {
      await splitFromExpenses(this.prisma, userId, before.occurredOn);
    }
    await rebalanceWeeks(this.prisma, userId);
    const changed = await this.find(userId, id);
    if (changed || !weekly) return changed;
    // It joined the expense its new category already had for that week.
    const joined = await this.prisma.transaction.findFirst({
      where: {
        userId,
        kind: 'weekly',
        categoryId: change.categoryId ?? before.categoryId,
        occurredOn: before.occurredOn,
      },
      select,
    });
    return joined && toResponse(joined);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    try {
      const row = await this.prisma.transaction.findFirst({ where: { id, userId } });
      if (!row) return false;
      await this.prisma.transaction.deleteMany({ where: { id, userId } });
      if (row.kind === 'weekly') await forgetWeek(this.prisma, userId, row);
      await rebalanceWeeks(this.prisma, userId);
      return true;
    } catch (error) {
      // A bill points at this expense (foreign key), so it is the payment of that bill.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new TransactionInUseError();
      }
      throw error;
    }
  }
}

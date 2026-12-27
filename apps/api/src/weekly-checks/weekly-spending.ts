import { splitByMonth, splitNow } from '@pennypeak/finance-engine';
import { UNSORTED_CATEGORY } from '@pennypeak/shared';
import { DEFAULT_CATEGORY_GROUPS } from '../categories/categories.seed.js';
import type { Prisma } from '../generated/prisma/client.js';

/** The client or an open transaction. */
type Db = Pick<
  Prisma.TransactionClient,
  'weeklyCheck' | 'weeklySplit' | 'transaction' | 'category' | 'categoryGroup' | 'user'
>;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);
const toDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

export interface Period {
  fromDay: string;
  fromAt: Date;
  day: string;
  takenAt: Date;
}

/**
 * Does something of this day belong to the period? The days after the check before, up to this
 * one. On the two days themselves the moment it was entered decides, so nothing is in two weeks.
 */
export function inPeriod(row: { occurredOn: Date; createdAt: Date }, p: Period): boolean {
  const day = dayOf(row.occurredOn);
  if (day === p.fromDay && p.fromDay !== p.day) return row.createdAt > p.fromAt;
  if (day === p.day) return row.createdAt <= p.takenAt;
  return day > p.fromDay && day < p.day;
}

/** How many weeks back a late receipt or bank file still changes what is not sorted. */
const WEEKS_KEPT_UP = 12;

/**
 * Keeps "not sorted yet" equal to what left the account minus everything that is known (ADR-074).
 * Called after every change of expenses, so a receipt, a paid bill or a bank file that comes later
 * takes its part out and nothing counts twice.
 */
export async function rebalanceWeeks(db: Db, userId: string): Promise<void> {
  const checks = await db.weeklyCheck.findMany({
    where: { userId, outMinor: { not: null } },
    orderBy: { day: 'desc' },
    take: WEEKS_KEPT_UP,
    include: { splits: true },
  });
  if (checks.length === 0) return;
  const rows = await db.transaction.findMany({
    where: {
      userId,
      occurredOn: { gte: checks[checks.length - 1]!.fromDay!, lte: checks[0]!.day },
    },
    select: {
      id: true,
      kind: true,
      amountMinor: true,
      occurredOn: true,
      createdAt: true,
      categoryId: true,
    },
  });
  for (const check of checks) {
    const period: Period = {
      fromDay: dayOf(check.fromDay!),
      fromAt: check.fromAt!,
      day: dayOf(check.day),
      takenAt: check.takenAt,
    };
    // The rough number of a month (ADR-073) is replaced by weeks, not part of them.
    const known = knownByCategory(rows, period);
    const knownMinor = [...known.values()].reduce((sum, amount) => sum + amount, 0);
    const totalMinor = Math.max(0, Number(check.outMinor) - knownMinor);
    const sorted = splitNow(
      check.splits.map((s) => ({
        categoryId: s.categoryId,
        amountMinor: Number(s.amountMinor),
        knownMinor: Number(s.knownMinor),
      })),
      known,
      totalMinor,
    );
    const unsorted = totalMinor - sorted.reduce((sum, p) => sum + p.amountMinor, 0);
    const parts = [...sorted];
    if (unsorted > 0) {
      parts.push({ categoryId: await unsortedCategory(db, userId), amountMinor: unsorted });
    }

    // One expense per month and category; what is there already is kept, with its note.
    const old = rows.filter((r) => {
      const day = dayOf(r.occurredOn);
      return r.kind === 'weekly' && day > period.fromDay && day <= period.day;
    });
    const used = new Set<string>();
    for (const { categoryId, amountMinor } of parts) {
      for (const part of splitByMonth(amountMinor, period.fromDay, period.day)) {
        if (part.amountMinor <= 0) continue;
        const row = old.find(
          (r) => !used.has(r.id) && r.categoryId === categoryId && dayOf(r.occurredOn) === part.day,
        );
        if (!row) {
          await db.transaction.create({
            data: {
              userId,
              kind: 'weekly',
              categoryId,
              amountMinor: part.amountMinor,
              occurredOn: toDate(part.day),
            },
          });
          continue;
        }
        used.add(row.id);
        if (Number(row.amountMinor) !== part.amountMinor) {
          await db.transaction.updateMany({
            where: { id: row.id, userId },
            data: { amountMinor: part.amountMinor },
          });
        }
      }
    }
    const extra = old.filter((r) => !used.has(r.id)).map((r) => r.id);
    if (extra.length > 0) {
      await db.transaction.deleteMany({ where: { userId, id: { in: extra } } });
    }
  }
}

/** What receipts, bills and imports say of a week, by category. */
export function knownByCategory(
  rows: readonly {
    kind: string;
    categoryId: string;
    amountMinor: bigint | number;
    occurredOn: Date;
    createdAt: Date;
  }[],
  period: Period,
): Map<string, number> {
  const known = new Map<string, number>();
  for (const row of rows) {
    if (row.kind === 'weekly' || row.kind === 'estimate' || !inPeriod(row, period)) continue;
    known.set(row.categoryId, (known.get(row.categoryId) ?? 0) + Number(row.amountMinor));
  }
  return known;
}

/** Keeps a week's split. An empty one leaves everything not sorted. */
export async function keepSplit(
  db: Db,
  userId: string,
  check: { id: string; fromDay: Date | null; fromAt: Date | null; day: Date; takenAt: Date },
  split: readonly { categoryId: string; amountMinor: number }[],
  sortKept: boolean,
): Promise<void> {
  const rows = await db.transaction.findMany({
    where: { userId, occurredOn: { gte: check.fromDay!, lte: check.day } },
    select: { kind: true, categoryId: true, amountMinor: true, occurredOn: true, createdAt: true },
  });
  const known = knownByCategory(rows, {
    fromDay: dayOf(check.fromDay!),
    fromAt: check.fromAt!,
    day: dayOf(check.day),
    takenAt: check.takenAt,
  });
  await db.weeklySplit.deleteMany({ where: { userId, weeklyCheckId: check.id } });
  if (split.length > 0) {
    await db.weeklySplit.createMany({
      data: split.map((part) => ({
        userId,
        weeklyCheckId: check.id,
        categoryId: part.categoryId,
        amountMinor: part.amountMinor,
        knownMinor: known.get(part.categoryId) ?? 0,
      })),
    });
  }
  await db.weeklyCheck.updateMany({ where: { id: check.id, userId }, data: { sortKept } });
}

/** A week's expenses were changed by hand: what they say now is its split. */
export async function splitFromExpenses(db: Db, userId: string, occurredOn: Date): Promise<void> {
  const check = await db.weeklyCheck.findFirst({
    where: {
      userId,
      outMinor: { not: null },
      day: { gte: occurredOn },
      fromDay: { lt: occurredOn },
    },
  });
  if (!check) return;
  const rows = await db.transaction.findMany({
    where: { userId, kind: 'weekly', occurredOn: { gt: check.fromDay!, lte: check.day } },
    select: { categoryId: true, amountMinor: true },
  });
  const unsorted = await unsortedCategory(db, userId);
  const byCategory = new Map<string, number>();
  for (const row of rows) {
    if (row.categoryId === unsorted) continue;
    byCategory.set(row.categoryId, (byCategory.get(row.categoryId) ?? 0) + Number(row.amountMinor));
  }
  await keepSplit(
    db,
    userId,
    check,
    [...byCategory].map(([categoryId, amountMinor]) => ({ categoryId, amountMinor })),
    false,
  );
}

/** The person's "Not sorted yet" category, made when first needed. */
export async function unsortedCategory(db: Db, userId: string): Promise<string> {
  const known = await db.category.findFirst({
    where: { userId, name: UNSORTED_CATEGORY },
    select: { id: true },
  });
  if (known) return known.id;
  const group = await db.categoryGroup.upsert({
    where: { userId_name: { userId, name: UNSORTED_CATEGORY } },
    create: { userId, name: UNSORTED_CATEGORY, sortOrder: DEFAULT_CATEGORY_GROUPS.length + 100 },
    update: {},
  });
  const category = await db.category.upsert({
    where: { groupId_name: { groupId: group.id, name: UNSORTED_CATEGORY } },
    create: { userId, groupId: group.id, name: UNSORTED_CATEGORY, sortOrder: 0 },
    update: {},
  });
  return category.id;
}

/** A week's expense was changed by hand: the week keeps the difference, so it stays as typed. */
export async function correctWeek(
  db: Db,
  userId: string,
  occurredOn: Date,
  byMinor: number,
): Promise<void> {
  const check = await db.weeklyCheck.findFirst({
    where: {
      userId,
      outMinor: { not: null },
      day: { gte: occurredOn },
      fromDay: { lt: occurredOn },
    },
  });
  if (!check) return;
  await db.weeklyCheck.updateMany({
    where: { id: check.id, userId },
    data: { outMinor: Number(check.outMinor) + byMinor },
  });
}

/**
 * A week's expense was deleted. A sorted part goes back to "not sorted yet": the money did leave the
 * account. Without any sorted part the whole week is not known any more.
 */
export async function forgetWeek(
  db: Db,
  userId: string,
  row: { occurredOn: Date; categoryId: string; amountMinor: bigint | number },
): Promise<void> {
  if (row.categoryId !== (await unsortedCategory(db, userId))) {
    return splitFromExpenses(db, userId, row.occurredOn);
  }
  const check = await db.weeklyCheck.findFirst({
    where: { userId, day: { gte: row.occurredOn }, fromDay: { lt: row.occurredOn } },
    include: { splits: { select: { id: true } } },
  });
  if (!check?.fromDay) return;
  if (check.splits.length > 0) {
    return correctWeek(db, userId, row.occurredOn, -Number(row.amountMinor));
  }
  await db.weeklyCheck.updateMany({ where: { id: check.id, userId }, data: { outMinor: null } });
  await db.transaction.deleteMany({
    where: { userId, kind: 'weekly', occurredOn: { gt: check.fromDay, lte: check.day } },
  });
}

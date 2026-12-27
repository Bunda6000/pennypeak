import { splitByMonth } from '@pennypeak/finance-engine';
import { UNSORTED_CATEGORY } from '@pennypeak/shared';
import { DEFAULT_CATEGORY_GROUPS } from '../categories/categories.seed.js';
import type { Prisma } from '../generated/prisma/client.js';

/** The client or an open transaction. */
type Db = Pick<
  Prisma.TransactionClient,
  'weeklyCheck' | 'transaction' | 'category' | 'categoryGroup' | 'user'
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
  });
  if (checks.length === 0) return;
  const rows = await db.transaction.findMany({
    where: {
      userId,
      occurredOn: { gte: checks[checks.length - 1]!.fromDay!, lte: checks[0]!.day },
    },
    select: { id: true, kind: true, amountMinor: true, occurredOn: true, createdAt: true },
  });
  const weekly = new Map<string, typeof rows>();
  for (const row of rows.filter((r) => r.kind === 'weekly')) {
    const day = dayOf(row.occurredOn);
    weekly.set(day, [...(weekly.get(day) ?? []), row]);
  }
  for (const check of checks) {
    const period: Period = {
      fromDay: dayOf(check.fromDay!),
      fromAt: check.fromAt!,
      day: dayOf(check.day),
      takenAt: check.takenAt,
    };
    // The rough number of a month (ADR-073) is replaced by weeks, not part of them.
    const known = rows
      .filter((r) => r.kind !== 'weekly' && r.kind !== 'estimate' && inPeriod(r, period))
      .reduce((sum, r) => sum + Number(r.amountMinor), 0);
    const unsorted = Math.max(0, Number(check.outMinor) - known);
    for (const part of splitByMonth(unsorted, period.fromDay, period.day)) {
      const [row, ...extra] = weekly.get(part.day) ?? [];
      const drop = part.amountMinor > 0 ? extra : [...(row ? [row] : []), ...extra];
      if (drop.length > 0) {
        await db.transaction.deleteMany({ where: { userId, id: { in: drop.map((r) => r.id) } } });
      }
      if (part.amountMinor <= 0) continue;
      if (!row) {
        await db.transaction.create({
          data: {
            userId,
            kind: 'weekly',
            categoryId: await unsortedCategory(db, userId),
            amountMinor: part.amountMinor,
            occurredOn: toDate(part.day),
          },
        });
      } else if (Number(row.amountMinor) !== part.amountMinor) {
        await db.transaction.updateMany({
          where: { id: row.id, userId },
          data: { amountMinor: part.amountMinor },
        });
      }
    }
  }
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

/** A week's expense was deleted: that week is not known any more. */
export async function forgetWeek(db: Db, userId: string, occurredOn: Date): Promise<void> {
  const check = await db.weeklyCheck.findFirst({
    where: { userId, day: { gte: occurredOn }, fromDay: { lt: occurredOn } },
  });
  if (!check?.fromDay) return;
  await db.weeklyCheck.updateMany({ where: { id: check.id, userId }, data: { outMinor: null } });
  await db.transaction.deleteMany({
    where: { userId, kind: 'weekly', occurredOn: { gt: check.fromDay, lte: check.day } },
  });
}

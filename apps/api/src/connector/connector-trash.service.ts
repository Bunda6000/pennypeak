import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type TransactionKind } from '@pennypeak/shared';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { rebalanceWeeks } from '../weekly-checks/weekly-spending.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;

export type TrashKind = 'expense' | 'income' | 'goal';

export interface TrashItem {
  id: string;
  kind: TrashKind;
  label: string;
  deletedBy: string;
  deletedAt: string;
}

/** A copy of a row that is about to be deleted. */
export interface Snapshot {
  label: string;
  payload: Record<string, unknown>;
}

/** JSON cannot hold a BigInt, so amounts are stored as text and turned back on restore. */
const plain = (row: unknown): Record<string, unknown> =>
  JSON.parse(
    JSON.stringify(row, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as Record<string, unknown>;

const money = (minor: bigint | string): string => (Number(minor) / 100).toFixed(2);
const day = (value: unknown): Date => new Date(String(value));
const optionalDay = (value: unknown): Date | null => (value ? day(value) : null);

/**
 * What an app deleted for a person is kept for 30 days, so a wrong delete can be undone (ADR-062).
 * Only apps with full access can delete, and only expenses, income and goals.
 */
@Injectable()
export class ConnectorTrashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async snapshot(userId: string, kind: TrashKind, id: string): Promise<Snapshot | null> {
    if (kind === 'expense') {
      const row = await this.prisma.transaction.findFirst({ where: { id, userId } });
      return row
        ? { label: `${money(row.amountMinor)} · ${row.note ?? ''}`.trim(), payload: plain(row) }
        : null;
    }
    if (kind === 'income') {
      const row = await this.prisma.income.findFirst({ where: { id, userId } });
      return row ? { label: `${row.name} ${money(row.amountMinor)}`, payload: plain(row) } : null;
    }
    const row = await this.prisma.savingsGoal.findFirst({
      where: { id, userId },
      include: { contributions: true },
    });
    return row ? { label: row.name, payload: plain(row) } : null;
  }

  async remember(
    userId: string,
    kind: TrashKind,
    snapshot: Snapshot,
    deletedBy: string,
  ): Promise<string> {
    const row = await this.prisma.connectorTrash.create({
      data: {
        userId,
        kind,
        label: snapshot.label.slice(0, 200),
        payload: snapshot.payload as never,
        deletedBy: deletedBy.slice(0, 100),
        deletedAt: this.clock.now(),
      },
    });
    return row.id;
  }

  /** Takes an entry back out, for a delete that did not go through. */
  async forget(userId: string, id: string): Promise<void> {
    await this.prisma.connectorTrash.deleteMany({ where: { id, userId } });
  }

  async list(userId: string): Promise<TrashItem[]> {
    const since = new Date(this.clock.now().getTime() - TRASH_DAYS * DAY_MS);
    const rows = await this.prisma.connectorTrash.findMany({
      where: { userId, deletedAt: { gte: since } },
      orderBy: { deletedAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind as TrashKind,
      label: r.label,
      deletedBy: r.deletedBy,
      deletedAt: r.deletedAt.toISOString(),
    }));
  }

  /** Puts the item back. Fails with "conflict" when it cannot be (for example its category is gone). */
  async restore(userId: string, id: string): Promise<TrashItem> {
    const row = await this.prisma.connectorTrash.findFirst({ where: { id, userId } });
    const since = this.clock.now().getTime() - TRASH_DAYS * DAY_MS;
    if (!row || row.deletedAt.getTime() < since) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'That item was not found.');
    }
    const p = row.payload as Record<string, unknown>;
    try {
      await this.prisma.$transaction(async (tx) => {
        if (row.kind === 'expense') {
          await tx.transaction.create({
            data: {
              id: String(p.id),
              userId,
              categoryId: String(p.categoryId),
              kind: p.kind as TransactionKind,
              amountMinor: BigInt(String(p.amountMinor)),
              occurredOn: day(p.occurredOn),
              note: (p.note as string | null) ?? null,
              createdAt: day(p.createdAt),
            },
          });
          await rebalanceWeeks(tx, userId);
        } else if (row.kind === 'income') {
          await tx.income.create({
            data: {
              id: String(p.id),
              userId,
              name: String(p.name),
              amountMinor: BigInt(String(p.amountMinor)),
              recurrence: p.recurrence as 'monthly' | 'one_off',
              receivedOn: optionalDay(p.receivedOn),
              startMonth: optionalDay(p.startMonth),
              endMonth: optionalDay(p.endMonth),
              payDay: (p.payDay as number | null) ?? null,
              createdAt: day(p.createdAt),
            },
          });
        } else {
          await tx.savingsGoal.create({
            data: {
              id: String(p.id),
              userId,
              name: String(p.name),
              kind: String(p.kind),
              targetMinor: p.targetMinor == null ? null : BigInt(String(p.targetMinor)),
              targetMonth: optionalDay(p.targetMonth),
              monthlyMinor: p.monthlyMinor == null ? null : BigInt(String(p.monthlyMinor)),
              priority: Number(p.priority),
              archivedAt: optionalDay(p.archivedAt),
              createdAt: day(p.createdAt),
            },
          });
          for (const c of (p.contributions as Record<string, unknown>[] | undefined) ?? []) {
            await tx.goalContribution.create({
              data: {
                id: String(c.id),
                userId,
                goalId: String(p.id),
                amountMinor: BigInt(String(c.amountMinor)),
                occurredOn: day(c.occurredOn),
                note: (c.note as string | null) ?? null,
                createdAt: day(c.createdAt),
              },
            });
          }
        }
        await tx.connectorTrash.delete({ where: { id: row.id } });
      });
    } catch {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCode.Conflict,
        'This could not be put back. It may already exist, or its category was removed.',
      );
    }
    return {
      id: row.id,
      kind: row.kind as TrashKind,
      label: row.label,
      deletedBy: row.deletedBy,
      deletedAt: row.deletedAt.toISOString(),
    };
  }

  /** Empties what is older than 30 days. */
  async purge(): Promise<void> {
    const before = new Date(this.clock.now().getTime() - TRASH_DAYS * DAY_MS);
    await this.prisma.connectorTrash.deleteMany({ where: { deletedAt: { lt: before } } });
  }
}

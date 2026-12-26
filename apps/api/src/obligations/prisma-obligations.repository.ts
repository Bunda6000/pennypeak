import { Injectable } from '@nestjs/common';
import type {
  ExtraPaymentKind,
  LoanType,
  ObligationGroupResponse,
  ObligationKind,
  ObligationRecurrence,
  ObligationResponse,
  RateChangeResponse,
} from '@pennypeak/shared';
import { randomUUID } from 'node:crypto';
import { installmentDetailsOf } from './installment-details.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  NewObligation,
  ObligationChange,
  ObligationsRepository,
} from './obligations.repository.js';

const select = {
  id: true,
  name: true,
  payee: true,
  categoryId: true,
  groupId: true,
  expectedAmountMinor: true,
  dueDay: true,
  recurrence: true,
  everyNMonths: true,
  months: true,
  startMonth: true,
  endMonth: true,
  kind: true,
  loanType: true,
  principalMinor: true,
  annualRateBp: true,
  contractTotalMinor: true,
  firstInstallmentMinor: true,
  fromInvoices: true,
  createdAt: true,
  category: { select: { name: true } },
  group: { select: { name: true } },
  rateChanges: {
    select: { effectiveMonth: true, annualRateBp: true, monthlyPaymentMinor: true },
    orderBy: { effectiveMonth: 'asc' },
  },
  extraPayments: {
    select: { id: true, paidOn: true, amountMinor: true, kind: true },
    orderBy: { paidOn: 'asc' },
  },
} as const;

interface Row {
  id: string;
  name: string;
  payee: string | null;
  categoryId: string;
  groupId: string | null;
  expectedAmountMinor: bigint;
  dueDay: number;
  recurrence: ObligationRecurrence;
  everyNMonths: number | null;
  months: number[];
  startMonth: Date;
  endMonth: Date | null;
  kind: ObligationKind;
  loanType: LoanType | null;
  principalMinor: bigint | null;
  annualRateBp: number | null;
  contractTotalMinor: bigint | null;
  firstInstallmentMinor: bigint | null;
  fromInvoices: boolean;
  createdAt: Date;
  category: { name: string };
  group: { name: string } | null;
  rateChanges: { effectiveMonth: Date; annualRateBp: number; monthlyPaymentMinor: bigint }[];
  extraPayments: { id: string; paidOn: Date; amountMinor: bigint; kind: ExtraPaymentKind }[];
}

// A DATE column comes back as midnight UTC, so the first 7 characters are the month.
const month = (date: Date | null) => (date ? date.toISOString().slice(0, 7) : null);
/** "2026-11" → 1 November 2026, midnight UTC. */
const toMonthStart = (value: string) => new Date(`${value}-01T00:00:00.000Z`);

/** `paidAmounts` is only used by installment plans: the expense amount of each paid bill. */
const toResponse = (row: Row, paidAmounts: readonly number[] = []): ObligationResponse => ({
  id: row.id,
  name: row.name,
  payee: row.payee,
  categoryId: row.categoryId,
  categoryName: row.category.name,
  expectedAmountMinor: Number(row.expectedAmountMinor),
  dueDay: row.dueDay,
  recurrence: row.recurrence,
  everyNMonths: row.everyNMonths,
  months: row.recurrence === 'custom_months' ? [...row.months].sort((a, b) => a - b) : null,
  startMonth: month(row.startMonth)!,
  endMonth: month(row.endMonth),
  createdMonth: month(row.createdAt)!,
  kind: row.kind,
  fromInvoices: row.fromInvoices,
  groupId: row.groupId,
  groupName: row.group?.name ?? null,
  loan:
    row.kind === 'loan' &&
    row.loanType !== null &&
    row.principalMinor !== null &&
    row.annualRateBp !== null
      ? {
          loanType: row.loanType,
          principalMinor: Number(row.principalMinor),
          annualRateBp: row.annualRateBp,
          rateChanges: row.rateChanges.map((c) => ({
            effectiveMonth: month(c.effectiveMonth)!,
            annualRateBp: c.annualRateBp,
            monthlyPaymentMinor: Number(c.monthlyPaymentMinor),
          })),
          extraPayments: row.extraPayments.map((e) => ({
            id: e.id,
            paidOn: e.paidOn.toISOString().slice(0, 10),
            amountMinor: Number(e.amountMinor),
            kind: e.kind,
          })),
        }
      : null,
  installment:
    row.kind === 'installment' &&
    row.contractTotalMinor !== null &&
    row.firstInstallmentMinor !== null
      ? installmentDetailsOf(
          Number(row.contractTotalMinor),
          Number(row.firstInstallmentMinor),
          Number(row.expectedAmountMinor),
          paidAmounts,
        )
      : null,
});

@Injectable()
export class PrismaObligationsRepository implements ObligationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, input: NewObligation): Promise<ObligationResponse> {
    const row = await this.prisma.obligation.create({
      data: {
        id: randomUUID(),
        userId,
        categoryId: input.categoryId,
        groupId: input.groupId ?? null,
        name: input.name,
        payee: input.payee,
        expectedAmountMinor: input.expectedAmountMinor,
        dueDay: input.dueDay,
        recurrence: input.recurrence,
        everyNMonths: input.everyNMonths,
        months: input.months,
        startMonth: toMonthStart(input.startMonth),
        endMonth: input.endMonth ? toMonthStart(input.endMonth) : null,
        fromInvoices: input.fromInvoices ?? false,
        ...(input.loan
          ? {
              kind: 'loan' as const,
              loanType: input.loan.loanType,
              principalMinor: input.loan.principalMinor,
              annualRateBp: input.loan.annualRateBp,
            }
          : {}),
        ...(input.installment
          ? {
              kind: 'installment' as const,
              contractTotalMinor: input.installment.contractTotalMinor,
              firstInstallmentMinor: input.installment.firstInstallmentMinor,
            }
          : {}),
      },
      select,
    });
    return toResponse(row);
  }

  async list(userId: string): Promise<ObligationResponse[]> {
    const rows = await this.prisma.obligation.findMany({
      where: { userId, archivedAt: null },
      orderBy: { createdAt: 'desc' },
      select,
    });
    const paid = await this.paidAmounts(userId, rows);
    return rows.map((row) => toResponse(row, paid.get(row.id)));
  }

  async find(userId: string, id: string): Promise<ObligationResponse | null> {
    const row = await this.prisma.obligation.findFirst({
      where: { id, userId, archivedAt: null },
      select,
    });
    if (!row) return null;
    const paid = await this.paidAmounts(userId, [row]);
    return toResponse(row, paid.get(row.id));
  }

  /** What each paid bill of the installment plans among `rows` really cost, by obligation. */
  private async paidAmounts(userId: string, rows: Row[]): Promise<Map<string, number[]>> {
    const ids = rows.filter((r) => r.kind === 'installment').map((r) => r.id);
    const byObligation = new Map<string, number[]>();
    if (ids.length === 0) return byObligation;
    const bills = await this.prisma.bill.findMany({
      where: { userId, obligationId: { in: ids }, transactionId: { not: null } },
      select: { obligationId: true, transaction: { select: { amountMinor: true } } },
    });
    for (const bill of bills) {
      if (!bill.transaction) continue;
      const list = byObligation.get(bill.obligationId) ?? [];
      list.push(Number(bill.transaction.amountMinor));
      byObligation.set(bill.obligationId, list);
    }
    return byObligation;
  }

  async update(
    userId: string,
    id: string,
    change: ObligationChange,
  ): Promise<ObligationResponse | null> {
    const { count } = await this.prisma.obligation.updateMany({
      where: { id, userId },
      data: {
        ...(change.name !== undefined ? { name: change.name } : {}),
        ...(change.payee !== undefined ? { payee: change.payee } : {}),
        ...(change.categoryId !== undefined ? { categoryId: change.categoryId } : {}),
        ...(change.groupId !== undefined ? { groupId: change.groupId } : {}),
        ...(change.expectedAmountMinor !== undefined
          ? { expectedAmountMinor: change.expectedAmountMinor }
          : {}),
        ...(change.dueDay !== undefined ? { dueDay: change.dueDay } : {}),
        ...(change.startMonth !== undefined ? { startMonth: toMonthStart(change.startMonth) } : {}),
        ...(change.endMonth !== undefined
          ? { endMonth: change.endMonth === null ? null : toMonthStart(change.endMonth) }
          : {}),
        ...(change.everyNMonths !== undefined ? { everyNMonths: change.everyNMonths } : {}),
        ...(change.months !== undefined ? { months: change.months } : {}),
        ...(change.loanType !== undefined ? { loanType: change.loanType } : {}),
        ...(change.principalMinor !== undefined ? { principalMinor: change.principalMinor } : {}),
      },
    });
    return count === 0 ? null : this.find(userId, id);
  }

  async upsertRateChange(
    userId: string,
    id: string,
    change: RateChangeResponse,
  ): Promise<ObligationResponse | null> {
    const owned = await this.prisma.obligation.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!owned) return null;
    const effectiveMonth = toMonthStart(change.effectiveMonth);
    await this.prisma.loanRateChange.upsert({
      where: { obligationId_effectiveMonth: { obligationId: id, effectiveMonth } },
      create: {
        id: randomUUID(),
        userId,
        obligationId: id,
        effectiveMonth,
        annualRateBp: change.annualRateBp,
        monthlyPaymentMinor: change.monthlyPaymentMinor,
      },
      update: {
        annualRateBp: change.annualRateBp,
        monthlyPaymentMinor: change.monthlyPaymentMinor,
      },
    });
    return this.find(userId, id);
  }

  async addExtraPayment(
    userId: string,
    id: string,
    payment: { paidOn: string; amountMinor: number; kind: ExtraPaymentKind },
  ): Promise<ObligationResponse | null> {
    const owned = await this.prisma.obligation.findFirst({
      where: { id, userId, archivedAt: null },
      select: { id: true },
    });
    if (!owned) return null;
    await this.prisma.loanExtraPayment.create({
      data: {
        id: randomUUID(),
        userId,
        obligationId: id,
        paidOn: new Date(`${payment.paidOn}T00:00:00.000Z`),
        amountMinor: payment.amountMinor,
        kind: payment.kind,
      },
    });
    return this.find(userId, id);
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.obligation.deleteMany({ where: { id, userId } });
    return count > 0;
  }

  async archive(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.obligation.updateMany({
      where: { id, userId, archivedAt: null },
      data: { archivedAt: new Date() },
    });
    return count > 0;
  }

  async listGroups(userId: string): Promise<ObligationGroupResponse[]> {
    const groups = await this.prisma.obligationGroup.findMany({
      where: { userId },
      select: { id: true, name: true },
    });
    return groups.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }

  async findGroup(userId: string, id: string): Promise<ObligationGroupResponse | null> {
    return this.prisma.obligationGroup.findFirst({
      where: { id, userId },
      select: { id: true, name: true },
    });
  }

  async createGroup(userId: string, name: string): Promise<ObligationGroupResponse> {
    return this.prisma.obligationGroup.create({
      data: { id: randomUUID(), userId, name },
      select: { id: true, name: true },
    });
  }

  async renameGroup(
    userId: string,
    id: string,
    name: string,
  ): Promise<ObligationGroupResponse | null> {
    const { count } = await this.prisma.obligationGroup.updateMany({
      where: { id, userId },
      data: { name },
    });
    return count === 0 ? null : this.findGroup(userId, id);
  }

  async removeGroup(userId: string, id: string): Promise<'removed' | 'not_found' | 'not_empty'> {
    const group = await this.findGroup(userId, id);
    if (!group) return 'not_found';
    const lines = await this.prisma.obligation.count({ where: { groupId: id, userId } });
    if (lines > 0) return 'not_empty';
    await this.prisma.obligationGroup.deleteMany({ where: { id, userId } });
    return 'removed';
  }
}

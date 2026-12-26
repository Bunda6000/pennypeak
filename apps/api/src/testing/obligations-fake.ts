import type {
  ExtraPaymentKind,
  ObligationGroupResponse,
  ObligationResponse,
  RateChangeResponse,
} from '@pennypeak/shared';
import { installmentDetailsOf } from '../obligations/installment-details.js';
import type {
  NewObligation,
  ObligationChange,
  ObligationsRepository,
} from '../obligations/obligations.repository.js';

type Row = Omit<ObligationResponse, 'installment' | 'groupName'> & {
  userId: string;
  archived: boolean;
  plan: { contractTotalMinor: number; firstInstallmentMinor: number } | null;
  /** What each paid installment cost; a test sets it with `setPaidAmounts`. */
  paidAmounts: number[];
};

/** Keeps each user's obligations apart and lists newest entered first, like the real repository. */
export class InMemoryObligations implements ObligationsRepository {
  readonly rows: Row[] = [];
  readonly groups: (ObligationGroupResponse & { userId: string })[] = [];
  private counter = 0;

  /** `createdMonth` says which month "now" is, so a test can enter a bill in a chosen month. */
  constructor(
    private readonly categoryName: (userId: string, categoryId: string) => string,
    private readonly createdMonth: () => string = () => '2026-11',
  ) {}

  async create(userId: string, input: NewObligation): Promise<ObligationResponse> {
    const row: Row = {
      id: `obl-${++this.counter}`,
      userId,
      name: input.name,
      payee: input.payee,
      categoryId: input.categoryId,
      categoryName: this.categoryName(userId, input.categoryId),
      groupId: input.groupId ?? null,
      expectedAmountMinor: input.expectedAmountMinor,
      dueDay: input.dueDay,
      recurrence: input.recurrence,
      everyNMonths: input.everyNMonths,
      months: input.recurrence === 'custom_months' ? [...input.months] : null,
      startMonth: input.startMonth,
      endMonth: input.endMonth,
      createdMonth: this.createdMonth(),
      kind: input.loan ? 'loan' : input.installment ? 'installment' : 'bill',
      loan: input.loan ? { ...input.loan, rateChanges: [], extraPayments: [] } : null,
      fromInvoices: input.fromInvoices ?? false,
      plan: input.installment ? { ...input.installment } : null,
      paidAmounts: [],
      archived: false,
    };
    this.rows.push(row);
    return this.response(row);
  }

  /** Stands in for the paid bills of an installment plan. */
  setPaidAmounts(id: string, amounts: number[]): void {
    const row = this.rows.find((r) => r.id === id);
    if (row) row.paidAmounts = [...amounts];
  }

  async list(userId: string): Promise<ObligationResponse[]> {
    return this.rows
      .filter((r) => r.userId === userId && !r.archived)
      .reverse()
      .map((r) => this.response(r));
  }

  async find(userId: string, id: string): Promise<ObligationResponse | null> {
    const row = this.rows.find((r) => r.id === id && r.userId === userId && !r.archived);
    return row ? this.response(row) : null;
  }

  async update(
    userId: string,
    id: string,
    change: ObligationChange,
  ): Promise<ObligationResponse | null> {
    const row = this.rows.find((r) => r.id === id && r.userId === userId);
    if (!row) return null;
    if (change.name !== undefined) row.name = change.name;
    if (change.payee !== undefined) row.payee = change.payee;
    if (change.categoryId !== undefined) {
      row.categoryId = change.categoryId;
      row.categoryName = this.categoryName(userId, change.categoryId);
    }
    if (change.groupId !== undefined) row.groupId = change.groupId;
    if (change.expectedAmountMinor !== undefined)
      row.expectedAmountMinor = change.expectedAmountMinor;
    if (change.dueDay !== undefined) row.dueDay = change.dueDay;
    if (change.startMonth !== undefined) row.startMonth = change.startMonth;
    if (change.endMonth !== undefined) row.endMonth = change.endMonth;
    if (change.everyNMonths !== undefined) row.everyNMonths = change.everyNMonths;
    if (change.months !== undefined) row.months = [...change.months];
    if (row.loan && change.loanType !== undefined) row.loan.loanType = change.loanType;
    if (row.loan && change.principalMinor !== undefined)
      row.loan.principalMinor = change.principalMinor;
    return this.response(row);
  }

  async upsertRateChange(
    userId: string,
    id: string,
    change: RateChangeResponse,
  ): Promise<ObligationResponse | null> {
    const row = this.rows.find((r) => r.id === id && r.userId === userId);
    if (!row || !row.loan) return null;
    const others = row.loan.rateChanges.filter((c) => c.effectiveMonth !== change.effectiveMonth);
    row.loan.rateChanges = [...others, { ...change }].sort((a, b) =>
      a.effectiveMonth.localeCompare(b.effectiveMonth),
    );
    return this.response(row);
  }

  async addExtraPayment(
    userId: string,
    id: string,
    payment: { paidOn: string; amountMinor: number; kind: ExtraPaymentKind },
  ): Promise<ObligationResponse | null> {
    const row = this.rows.find((r) => r.id === id && r.userId === userId && !r.archived);
    if (!row || !row.loan) return null;
    row.loan.extraPayments = [
      ...row.loan.extraPayments,
      { id: `extra-${++this.counter}`, ...payment },
    ].sort((a, b) => a.paidOn.localeCompare(b.paidOn));
    return this.response(row);
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const index = this.rows.findIndex((r) => r.id === id && r.userId === userId);
    if (index < 0) return false;
    this.rows.splice(index, 1);
    return true;
  }

  async archive(userId: string, id: string): Promise<boolean> {
    const row = this.rows.find((r) => r.id === id && r.userId === userId && !r.archived);
    if (!row) return false;
    row.archived = true;
    return true;
  }

  private groupName(row: Row): string | null {
    return this.groups.find((g) => g.id === row.groupId && g.userId === row.userId)?.name ?? null;
  }

  private response(row: Row): ObligationResponse {
    return {
      id: row.id,
      name: row.name,
      payee: row.payee,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      groupId: row.groupId,
      groupName: this.groupName(row),
      expectedAmountMinor: row.expectedAmountMinor,
      dueDay: row.dueDay,
      recurrence: row.recurrence,
      everyNMonths: row.everyNMonths,
      months: row.months ? [...row.months] : null,
      startMonth: row.startMonth,
      endMonth: row.endMonth,
      createdMonth: row.createdMonth,
      kind: row.kind,
      fromInvoices: row.fromInvoices,
      installment: row.plan
        ? installmentDetailsOf(
            row.plan.contractTotalMinor,
            row.plan.firstInstallmentMinor,
            row.expectedAmountMinor,
            row.paidAmounts,
          )
        : null,
      loan: row.loan
        ? {
            ...row.loan,
            rateChanges: row.loan.rateChanges.map((c) => ({ ...c })),
            extraPayments: row.loan.extraPayments.map((e) => ({ ...e })),
          }
        : null,
    };
  }

  async listGroups(userId: string): Promise<ObligationGroupResponse[]> {
    return this.groups
      .filter((g) => g.userId === userId)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }

  async findGroup(userId: string, id: string): Promise<ObligationGroupResponse | null> {
    const group = this.groups.find((g) => g.id === id && g.userId === userId);
    return group ? { id: group.id, name: group.name } : null;
  }

  async createGroup(userId: string, name: string): Promise<ObligationGroupResponse> {
    const group = { id: `grp-${++this.counter}`, userId, name };
    this.groups.push(group);
    return { id: group.id, name };
  }

  async renameGroup(
    userId: string,
    id: string,
    name: string,
  ): Promise<ObligationGroupResponse | null> {
    const group = this.groups.find((g) => g.id === id && g.userId === userId);
    if (!group) return null;
    group.name = name;
    return { id, name };
  }

  async removeGroup(userId: string, id: string): Promise<'removed' | 'not_found' | 'not_empty'> {
    const index = this.groups.findIndex((g) => g.id === id && g.userId === userId);
    if (index < 0) return 'not_found';
    if (this.rows.some((r) => r.groupId === id && r.userId === userId)) return 'not_empty';
    this.groups.splice(index, 1);
    return 'removed';
  }
}

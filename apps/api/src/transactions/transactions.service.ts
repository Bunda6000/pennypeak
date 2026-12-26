import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type CreateExpenseData,
  ErrorCode,
  type MonthTransactionsResponse,
  type SpendingEstimateData,
  type TransactionResponse,
  type TransactionsResponse,
  type UpdateExpenseData,
} from '@pennypeak/shared';
import { DEFAULT_CATEGORY_GROUPS } from '../categories/categories.seed.js';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { deviceDay } from '../common/device-day.js';
import {
  CATEGORIES_REPOSITORY,
  type CategoriesRepository,
} from '../categories/categories.repository.js';
import {
  TRANSACTIONS_REPOSITORY,
  type TransactionChange,
  TransactionInUseError,
  type TransactionsRepository,
} from './transactions.repository.js';

export const DEFAULT_RECENT_LIMIT = 10;
export const MAX_RECENT_LIMIT = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

const notFound = (what: string) =>
  new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, `${what} not found.`);

@Injectable()
export class TransactionsService {
  constructor(
    @Inject(TRANSACTIONS_REPOSITORY) private readonly transactions: TransactionsRepository,
    @Inject(CATEGORIES_REPOSITORY) private readonly categories: CategoriesRepository,
    private readonly clock: Clock,
  ) {}

  async createExpense(userId: string, input: CreateExpenseData): Promise<TransactionResponse> {
    await this.assertCategoryUsable(userId, input.categoryId);
    this.assertNotInTheFuture(input.occurredOn);

    return this.transactions.create(userId, {
      kind: input.kind ?? 'expense',
      categoryId: input.categoryId,
      amountMinor: input.amountMinor,
      occurredOn: input.occurredOn,
      note: input.note ? input.note : null,
    });
  }

  /**
   * Keeps one rough number for the month so far (ADR-073). What was already added this month is
   * taken off, so nothing counts twice; a new number replaces the earlier one. The category is
   * "Other", or the first one there is when the person has removed it.
   */
  async setEstimate(userId: string, input: SpendingEstimateData): Promise<TransactionResponse> {
    const today = deviceDay(this.clock.now(), input.today);
    const everyday = (await this.transactions.listMonth(userId, today.slice(0, 7))).filter(
      (t) => t.billId === null,
    );
    const earlier = everyday.find((t) => t.kind === 'estimate');
    const addedMinor = everyday
      .filter((t) => t.kind !== 'estimate')
      .reduce((sum, t) => sum + t.amountMinor, 0);
    const amountMinor = input.amountMinor - addedMinor;
    if (amountMinor <= 0) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.ValidationFailed,
        'Some fields are invalid.',
        { amountMinor: 'That is not more than what you already added this month' },
      );
    }
    if (earlier) {
      const updated = await this.transactions.update(userId, earlier.id, {
        amountMinor,
        occurredOn: today,
      });
      if (!updated) throw notFound('Transaction');
      return updated;
    }
    // The default categories are made on first use, and this can be the very first thing.
    if (await this.categories.needsSeeding(userId)) {
      await this.categories.seedDefaultsOnce(userId, DEFAULT_CATEGORY_GROUPS, this.clock.now());
    }
    const { groups } = await this.categories.list(userId, false);
    const other = groups
      .find((g) => g.name === 'Other')
      ?.categories.find((c) => c.name === 'Other');
    const category = other ?? groups.flatMap((g) => g.categories)[0];
    if (!category) throw notFound('Category');
    return this.transactions.create(userId, {
      kind: 'estimate',
      categoryId: category.id,
      amountMinor,
      occurredOn: today,
      note: null,
    });
  }

  async listRecent(userId: string, requested?: number): Promise<TransactionsResponse> {
    const wanted = Number.isInteger(requested) ? (requested as number) : DEFAULT_RECENT_LIMIT;
    const limit = Math.min(Math.max(wanted, 1), MAX_RECENT_LIMIT);
    return { transactions: await this.transactions.listRecent(userId, limit) };
  }

  /** A whole month, with the total of what is listed (so the total follows the category filter). */
  async listMonth(
    userId: string,
    month: string,
    categoryIds?: readonly string[],
  ): Promise<MonthTransactionsResponse> {
    const transactions = await this.transactions.listMonth(userId, month, categoryIds);
    const totalMinor = transactions.reduce((sum, t) => sum + t.amountMinor, 0);
    return { month, transactions, totalMinor };
  }

  /**
   * Changes an expense. Moving it to a different category needs an active one; keeping the same
   * category is always fine, even if that category was archived since.
   */
  async updateExpense(
    userId: string,
    id: string,
    input: UpdateExpenseData,
  ): Promise<TransactionResponse> {
    const existing = await this.transactions.find(userId, id);
    if (!existing) throw notFound('Transaction');

    if (input.categoryId !== undefined && input.categoryId !== existing.categoryId) {
      await this.assertCategoryUsable(userId, input.categoryId);
    }
    if (input.occurredOn !== undefined) this.assertNotInTheFuture(input.occurredOn);

    const change: TransactionChange = {
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.amountMinor !== undefined ? { amountMinor: input.amountMinor } : {}),
      ...(input.occurredOn !== undefined ? { occurredOn: input.occurredOn } : {}),
      ...(input.note !== undefined ? { note: input.note ? input.note : null } : {}),
    };
    const updated = await this.transactions.update(userId, id, change);
    if (!updated) throw notFound('Transaction');
    return updated;
  }

  async deleteExpense(userId: string, id: string): Promise<void> {
    try {
      if (!(await this.transactions.delete(userId, id))) throw notFound('Transaction');
    } catch (error) {
      if (error instanceof TransactionInUseError) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCode.Conflict,
          'This expense is the payment of a bill. Undo the payment on the Bills screen first.',
        );
      }
      throw error;
    }
  }

  /** The category must be the user's own (else "not found") and not archived (else "conflict"). */
  private async assertCategoryUsable(userId: string, categoryId: string): Promise<void> {
    const category = await this.categories.findCategory(userId, categoryId);
    if (!category) throw notFound('Category');
    if (category.archived || category.groupArchived) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ErrorCode.Conflict,
        'This category is archived. Pick another one.',
      );
    }
  }

  /** One day of slack: the phone's "today" can be a day ahead of the server's UTC date. */
  private assertNotInTheFuture(day: string): void {
    const latest = new Date(this.clock.now().getTime() + DAY_MS).toISOString().slice(0, 10);
    if (day > latest) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.ValidationFailed,
        'Some fields are invalid.',
        { occurredOn: 'Date cannot be in the future' },
      );
    }
  }
}

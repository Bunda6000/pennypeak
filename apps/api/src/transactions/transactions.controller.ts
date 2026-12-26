import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  type CreateExpenseData,
  createExpenseSchema,
  ErrorCode,
  type MonthTransactionsResponse,
  type SpendingEstimateData,
  spendingEstimateSchema,
  monthSchema,
  type TransactionResponse,
  type TransactionsResponse,
  type UpdateExpenseData,
  updateExpenseSchema,
} from '@pennypeak/shared';
import { z } from 'zod';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { ApiException } from '../common/api.exception.js';
import { UuidParamPipe } from '../common/uuid-param.pipe.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { TransactionsService } from './transactions.service.js';

const invalid = (details: Record<string, string>) =>
  new ApiException(
    HttpStatus.BAD_REQUEST,
    ErrorCode.ValidationFailed,
    'Some fields are invalid.',
    details,
  );

const MAX_CATEGORY_FILTER = 50;

/** The categories to narrow a month to: `categoryId` (one) and/or `categoryIds` (comma-separated). */
function categoryFilter(single: unknown, many: unknown): string[] | undefined {
  if (single === undefined && many === undefined) return undefined;
  const ids: string[] = [];
  if (single !== undefined) {
    if (typeof single !== 'string' || !z.uuid().safeParse(single).success) {
      throw invalid({ categoryId: 'Choose a category' });
    }
    ids.push(single);
  }
  if (many !== undefined) {
    const parsed = z
      .string()
      .transform((text) => text.split(','))
      .pipe(z.array(z.uuid()).min(1).max(MAX_CATEGORY_FILTER))
      .safeParse(many);
    if (!parsed.success) throw invalid({ categoryIds: 'Choose categories' });
    ids.push(...parsed.data);
  }
  return [...new Set(ids)];
}

@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<CreateExpenseData>(createExpenseSchema)) body: CreateExpenseData,
  ): Promise<TransactionResponse> {
    return this.transactions.createExpense(user.id, body);
  }

  /** One rough number for everyday spending since the 1st; asking again replaces it. */
  @Put('estimate')
  estimate(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<SpendingEstimateData>(spendingEstimateSchema))
    body: SpendingEstimateData,
  ): Promise<TransactionResponse> {
    return this.transactions.setEstimate(user.id, body);
  }

  /**
   * Without `month`: the newest transactions, `?limit=` 1 to 50 (default 10; anything else falls
   * back to the default). With `?month=2026-11`: that whole month plus its total, optionally of
   * one category (`&categoryId=`) or several (`&categoryIds=id1,id2`, up to 50), which is only
   * allowed together with a month.
   */
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
    @Query('month') month?: unknown,
    @Query('categoryId') categoryId?: unknown,
    @Query('categoryIds') categoryIds?: unknown,
  ): Promise<TransactionsResponse | MonthTransactionsResponse> {
    if (month === undefined) {
      if (categoryId !== undefined || categoryIds !== undefined) {
        throw invalid({ month: 'Choose a month' });
      }
      const parsed = limit !== undefined && /^\d+$/.test(limit) ? Number(limit) : undefined;
      return this.transactions.listRecent(user.id, parsed);
    }

    const parsedMonth = monthSchema.safeParse(month);
    if (!parsedMonth.success) throw invalid({ month: parsedMonth.error.issues[0]!.message });
    return this.transactions.listMonth(
      user.id,
      parsedMonth.data,
      categoryFilter(categoryId, categoryIds),
    );
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodValidationPipe<UpdateExpenseData>(updateExpenseSchema)) body: UpdateExpenseData,
  ): Promise<TransactionResponse> {
    return this.transactions.updateExpense(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<void> {
    return this.transactions.deleteExpense(user.id, id);
  }
}

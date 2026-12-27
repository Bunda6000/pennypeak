import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import {
  type CategoryHistoryResponse,
  type CategoryLimitData,
  categoryLimitSchema,
  type MonthSpendingResponse,
} from '@pennypeak/shared';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { parseMonthQuery } from '../common/month-query.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CategorySpendingService } from './category-spending.service.js';

@Controller('spending')
export class CategorySpendingController {
  constructor(private readonly spending: CategorySpendingService) {}

  /** `month` is the running one when left out; `today` is the device's own day. */
  @Get()
  month(
    @CurrentUser() user: AuthenticatedUser,
    @Query('month') month?: string,
    @Query('today') today?: string,
  ): Promise<MonthSpendingResponse> {
    return this.spending.month(
      user.id,
      month === undefined ? undefined : parseMonthQuery(month),
      today,
    );
  }

  @Get(':categoryId')
  category(
    @CurrentUser() user: AuthenticatedUser,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Query('today') today?: string,
  ): Promise<CategoryHistoryResponse> {
    return this.spending.category(user.id, categoryId, today);
  }

  @Put(':categoryId/limit')
  limit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Body(new ZodValidationPipe<CategoryLimitData>(categoryLimitSchema)) body: CategoryLimitData,
    @Query('today') today?: string,
  ): Promise<CategoryHistoryResponse> {
    return this.spending.setLimit(user.id, categoryId, body.limitMinor, today);
  }
}

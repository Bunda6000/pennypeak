import { Controller, Get, Query } from '@nestjs/common';
import type { LeftToSpendResponse, MonthSummaryResponse } from '@pennypeak/shared';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { parseMonthQuery } from '../common/month-query.js';
import { LeftToSpendService } from './left-to-spend.service.js';
import { SummaryService } from './summary.service.js';

@Controller('summary')
export class SummaryController {
  constructor(
    private readonly summary: SummaryService,
    private readonly left: LeftToSpendService,
  ) {}

  /** `?month=2026-11` is required. */
  @Get()
  month(
    @CurrentUser() user: AuthenticatedUser,
    @Query('month') month?: unknown,
  ): Promise<MonthSummaryResponse> {
    return this.summary.month(user.id, parseMonthQuery(month));
  }

  /** What is still free to spend in the month, with its parts. `?month=2026-11` is required;
   * `today` is the device's own day. */
  @Get('left-to-spend')
  leftToSpend(
    @CurrentUser() user: AuthenticatedUser,
    @Query('month') month?: unknown,
    @Query('today') today?: string,
  ): Promise<LeftToSpendResponse> {
    return this.left.month(user.id, parseMonthQuery(month), today);
  }
}

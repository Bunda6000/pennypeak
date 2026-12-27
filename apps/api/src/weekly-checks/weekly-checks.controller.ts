import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import {
  type SaveWeeklyCheckData,
  type SaveWeeklyCheckResponse,
  saveWeeklyCheckSchema,
  type SortWeekData,
  sortWeekSchema,
  type WeeklyCheckResponse,
  type WeeksToSortResponse,
} from '@pennypeak/shared';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { WeeklyChecksService } from './weekly-checks.service.js';

@Controller('weekly-check')
export class WeeklyChecksController {
  constructor(private readonly checks: WeeklyChecksService) {}

  /** `today` is the device's own day. */
  @Get()
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Query('today') today?: string,
  ): Promise<WeeklyCheckResponse> {
    return this.checks.status(user.id, today);
  }

  /** The weeks that are not sorted into categories yet. */
  @Get('sort')
  toSort(@CurrentUser() user: AuthenticatedUser): Promise<WeeksToSortResponse> {
    return this.checks.toSort(user.id);
  }

  @Put('sort')
  sort(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<SortWeekData>(sortWeekSchema)) body: SortWeekData,
  ): Promise<WeeksToSortResponse> {
    return this.checks.sort(user.id, body);
  }

  @Put()
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<SaveWeeklyCheckData>(saveWeeklyCheckSchema))
    body: SaveWeeklyCheckData,
  ): Promise<SaveWeeklyCheckResponse> {
    return this.checks.save(user.id, body);
  }
}

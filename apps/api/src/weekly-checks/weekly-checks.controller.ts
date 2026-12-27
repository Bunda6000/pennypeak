import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import {
  type SaveWeeklyCheckData,
  type SaveWeeklyCheckResponse,
  saveWeeklyCheckSchema,
  type WeeklyCheckResponse,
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

  @Put()
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<SaveWeeklyCheckData>(saveWeeklyCheckSchema))
    body: SaveWeeklyCheckData,
  ): Promise<SaveWeeklyCheckResponse> {
    return this.checks.save(user.id, body);
  }
}

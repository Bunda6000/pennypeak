import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Post, Put } from '@nestjs/common';
import {
  type PushConfigResponse,
  type PushKinds,
  type PushSubscribeData,
  type PushUnsubscribeData,
  pushKindsSchema,
  pushSubscribeSchema,
  pushUnsubscribeSchema,
} from '@pennypeak/shared';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PushService } from './push.service.js';

@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  /** The public key the browser needs, and whether this person already has a device subscribed. */
  @Get('config')
  config(@CurrentUser() user: AuthenticatedUser): Promise<PushConfigResponse> {
    return this.push.config(user.id);
  }

  /** Which notifications the person wants, on all their devices. */
  @Put('kinds')
  setKinds(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<PushKinds>(pushKindsSchema)) body: PushKinds,
  ): Promise<PushKinds> {
    return this.push.setKinds(user.id, body);
  }

  @Post('subscriptions')
  @HttpCode(HttpStatus.NO_CONTENT)
  async subscribe(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<PushSubscribeData>(pushSubscribeSchema)) body: PushSubscribeData,
  ): Promise<void> {
    await this.push.subscribe(user.id, body);
  }

  @Delete('subscriptions')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unsubscribe(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<PushUnsubscribeData>(pushUnsubscribeSchema))
    body: PushUnsubscribeData,
  ): Promise<void> {
    await this.push.unsubscribe(user.id, body.endpoint);
  }

  /** Sends a test notification to the person's own devices. */
  @Post('test')
  @HttpCode(HttpStatus.OK)
  async test(@CurrentUser() user: AuthenticatedUser): Promise<{ delivered: number }> {
    return { delivered: await this.push.test(user.id) };
  }
}

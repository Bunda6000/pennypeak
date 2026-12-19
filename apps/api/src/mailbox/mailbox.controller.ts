import {
  Body,
  Controller,
  Param,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
  Redirect,
} from '@nestjs/common';
import {
  ErrorCode,
  type DisconnectMailboxData,
  MAILBOX_PROVIDERS,
  type MailboxProvider,
  disconnectMailboxSchema,
  type MailboxResponse,
  type MailboxStartResponse,
  type MailboxSyncResponse,
  type UpdateMailboxData,
  updateMailboxSchema,
} from '@pennypeak/shared';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { ApiException } from '../common/api.exception.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { publicBase } from '../connector/connector.urls.js';
import { MailboxService } from './mailbox.service.js';

function providerOf(value: string): MailboxProvider {
  if (!(MAILBOX_PROVIDERS as readonly string[]).includes(value)) {
    throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'Unknown mailbox type.');
  }
  return value as MailboxProvider;
}

@Controller('mailbox')
export class MailboxController {
  constructor(private readonly mailbox: MailboxService) {}

  @Get()
  status(@CurrentUser() user: AuthenticatedUser): Promise<MailboxResponse> {
    return this.mailbox.status(user.id);
  }

  /** Where to send the person to approve read access. `days` is the first look-back: 30 or 90. */
  @Post(':provider/start')
  @HttpCode(HttpStatus.OK)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provider') provider: string,
    @Query('days') days?: string,
  ): MailboxStartResponse {
    return this.mailbox.start(user.id, providerOf(provider), days === '90' ? 90 : 30);
  }

  /** The provider sends the browser back here. The signed state says who it is; there is no login. */
  @Public()
  @Get(':provider/callback')
  @Redirect()
  async callback(
    @Param('provider') provider: string,
    @Query('code') code?: string,
    @Query('state') state?: string,
  ): Promise<{ url: string }> {
    const ok =
      code && state ? await this.mailbox.complete(providerOf(provider), code, state) : false;
    return { url: `${publicBase()}/inbox?mailbox=${ok ? 'connected' : 'failed'}` };
  }

  @Post('sync')
  @HttpCode(HttpStatus.OK)
  sync(@CurrentUser() user: AuthenticatedUser): Promise<MailboxSyncResponse> {
    return this.mailbox.sync(user.id);
  }

  @Patch()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<UpdateMailboxData>(updateMailboxSchema)) body: UpdateMailboxData,
  ): Promise<MailboxResponse> {
    return this.mailbox.setStatus(user.id, body.status);
  }

  @Delete()
  disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<DisconnectMailboxData>(disconnectMailboxSchema))
    body: DisconnectMailboxData,
  ): Promise<MailboxResponse> {
    return this.mailbox.disconnect(user.id, body.purge);
  }
}

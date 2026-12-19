import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  type ConfirmInboxData,
  confirmInboxSchema,
  type InboxResponse,
  type PasteEmailData,
  pasteEmailSchema,
  type UntrustSenderData,
  untrustSenderSchema,
} from '@pennypeak/shared';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { UuidParamPipe } from '../common/uuid-param.pipe.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { InboundEmailService } from './inbound-email.service.js';

@Controller('inbox')
export class InboxController {
  constructor(private readonly emails: InboundEmailService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser): Promise<InboxResponse> {
    return this.emails.list(user.id);
  }

  /** Paste an email by hand: for your own account. */
  @Post('paste')
  async paste(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<PasteEmailData>(pasteEmailSchema)) body: PasteEmailData,
  ): Promise<InboxResponse & { accepted: boolean }> {
    const { accepted } = await this.emails.paste(user.id, body);
    return { ...(await this.emails.list(user.id)), accepted };
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodValidationPipe<ConfirmInboxData>(confirmInboxSchema)) body: ConfirmInboxData,
  ): Promise<InboxResponse> {
    return this.emails.confirm(user.id, id, body.billIds, body.trustSender);
  }

  /** Stop applying a sender's emails automatically. */
  @Post('untrust')
  @HttpCode(HttpStatus.OK)
  untrust(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<UntrustSenderData>(untrustSenderSchema)) body: UntrustSenderData,
  ): Promise<InboxResponse> {
    return this.emails.untrust(user.id, body.from);
  }

  @Post(':id/ignore')
  @HttpCode(HttpStatus.OK)
  ignore(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<InboxResponse> {
    return this.emails.ignore(user.id, id);
  }
}

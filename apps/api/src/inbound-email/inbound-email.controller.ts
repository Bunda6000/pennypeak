import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  type ConfirmInboxData,
  confirmInboxSchema,
  ErrorCode,
  type InboundEmailData,
  inboundEmailSchema,
  type InboxResponse,
  type PasteEmailData,
  pasteEmailSchema,
  type UntrustSenderData,
  untrustSenderSchema,
} from '@pennypeak/shared';
import { timingSafeEqual } from 'node:crypto';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { ApiException } from '../common/api.exception.js';
import { UuidParamPipe } from '../common/uuid-param.pipe.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { InboundEmailService } from './inbound-email.service.js';

/** True when the header is exactly the secret, compared in constant time. A short or missing secret closes the door. */
export function isInboundAuthorized(
  header: string | undefined,
  secret: string | undefined,
): boolean {
  if (!secret || secret.length < 16 || !header) return false;
  const expected = Buffer.from(secret);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Called by the email service for every email sent to a bills address. Not a user endpoint: it has
 * its own secret instead of a login, and without a configured secret it is closed.
 */
@Public()
@Controller('inbound')
export class InboundEmailController {
  constructor(private readonly emails: InboundEmailService) {}

  @Post('email')
  @HttpCode(HttpStatus.ACCEPTED)
  receive(
    @Headers('x-inbound-secret') secret: string | undefined,
    @Body(new ZodValidationPipe<InboundEmailData>(inboundEmailSchema)) body: InboundEmailData,
  ) {
    if (!isInboundAuthorized(secret, process.env.INBOUND_EMAIL_SECRET)) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ErrorCode.Unauthorized, 'Not authorized.');
    }
    return this.emails.receive(body);
  }
}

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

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
  type ReadWithAiResponse,
  type UntrustSenderData,
  untrustSenderSchema,
} from '@pennypeak/shared';
import { timingSafeEqual } from 'node:crypto';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { ApiException } from '../common/api.exception.js';
import { UuidParamPipe } from '../common/uuid-param.pipe.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { InboundEmailService, tokenFromAddress } from './inbound-email.service.js';
import { fetchReceivedEmail, isSignedByResend, readReceivedEvent } from './resend.js';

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

  /**
   * Resend's webhook for received email. The body arrives unparsed (see app.setup.ts), because the
   * signature is over the exact bytes. An error answer makes Resend try again later.
   */
  @Post('resend')
  @HttpCode(HttpStatus.OK)
  async receiveFromResend(
    @Headers('svix-id') id: string | undefined,
    @Headers('svix-timestamp') timestamp: string | undefined,
    @Headers('svix-signature') signature: string | undefined,
    @Body() body: unknown,
  ): Promise<{ received: true }> {
    const { RESEND_WEBHOOK_SECRET: secret, RESEND_API_KEY: apiKey } = process.env;
    const now = Math.floor(Date.now() / 1000);
    if (
      !apiKey ||
      !Buffer.isBuffer(body) ||
      !isSignedByResend(body, { id, timestamp, signature }, secret, now)
    ) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ErrorCode.Unauthorized, 'Not authorized.');
    }
    const event = readReceivedEvent(body);
    const to = event?.recipients.find((address) => tokenFromAddress(address) !== null);
    // Other events, and mail to an address that is not a bills address, are answered and dropped.
    if (event && to) {
      await this.emails.receive({
        to,
        sourceId: event.emailId,
        ...(await fetchReceivedEmail(event.emailId, apiKey)),
      });
    }
    return { received: true };
  }
}

@Controller('inbox')
export class InboxController {
  constructor(private readonly emails: InboundEmailService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser): Promise<InboxResponse> {
    return this.emails.list(user.id);
  }

  /** A new forwarding address; the old one stops working. */
  @Post('address/new')
  @HttpCode(HttpStatus.OK)
  renewAddress(@CurrentUser() user: AuthenticatedUser): Promise<InboxResponse> {
    return this.emails.renewAddress(user.id);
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
    return this.emails.confirm(user.id, id, body.billIds, body.trustSender, body);
  }

  /** Asks AI to read an email PennyPeak could not read. Only after the person agreed to it. */
  @Post(':id/read-with-ai')
  @HttpCode(HttpStatus.OK)
  readWithAi(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<ReadWithAiResponse> {
    return this.emails.readWithAi(user.id, id);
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

  /** Takes back what an email of a trusted sender did, and puts the email up for review. */
  @Post(':id/undo')
  @HttpCode(HttpStatus.OK)
  undo(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<InboxResponse> {
    return this.emails.undo(user.id, id);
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

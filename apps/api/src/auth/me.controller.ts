import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import {
  type DeleteAccountData,
  deleteAccountSchema,
  type UpdateAiEmailBillsData,
  updateAiEmailBillsSchema,
  type UpdateCountryData,
  updateCountrySchema,
  type UpdateCurrencyData,
  updateCurrencySchema,
  type UpdateNavBarData,
  updateNavBarSchema,
  type UserResponse,
} from '@pennypeak/shared';
import type { Request, Response } from 'express';
import { ConnectorService } from '../connector/connector.service.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AuthConfig } from './auth.config.js';
import { clearRefreshCookie } from './refresh-cookie.js';
import { SessionService } from './session.service.js';
import { AuthService, clientIp } from './auth.service.js';
import { type AuthenticatedUser, CurrentUser } from './current-user.decorator.js';

@Controller('me')
export class MeController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly config: AuthConfig,
    private readonly connectors: ConnectorService,
  ) {}

  @Get()
  me(@CurrentUser() user: AuthenticatedUser): Promise<UserResponse> {
    return this.auth.getProfile(user.id);
  }

  /** The currency amounts are shown in. Only the label changes; no amount is converted. */
  @Put('currency')
  setCurrency(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<UpdateCurrencyData>(updateCurrencySchema)) body: UpdateCurrencyData,
  ): Promise<UserResponse> {
    return this.auth.setCurrency(user.id, body.currency);
  }

  /** Where the person lives. Only bills read from now on use it. */
  @Put('country')
  setCountry(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<UpdateCountryData>(updateCountrySchema)) body: UpdateCountryData,
  ): Promise<UserResponse> {
    return this.auth.setCountry(user.id, body.country);
  }

  /** Whether AI may read the bill emails PennyPeak cannot read. Turning it on is the consent. */
  @Put('ai-email-bills')
  setAiEmailBills(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<UpdateAiEmailBillsData>(updateAiEmailBillsSchema))
    body: UpdateAiEmailBillsData,
  ): Promise<UserResponse> {
    return this.auth.setAiEmailBills(user.id, body.on);
  }

  /** The screens on the phone's bottom bar, in the user's order; follows the account to every device. */
  @Put('nav-bar')
  setNavBar(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<UpdateNavBarData>(updateNavBarSchema)) body: UpdateNavBarData,
  ): Promise<UserResponse> {
    return this.auth.setNavBar(user.id, body.items);
  }

  /**
   * Deletes the account and everything in it, after the password is given again. Every login goes
   * with it (the refresh tokens are the user's rows) and this device's cookie is cleared.
   */
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<DeleteAccountData>(deleteAccountSchema)) body: DeleteAccountData,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.deleteAccount(user.id, body.password, clientIp(req));
    clearRefreshCookie(res, this.config.cookieSecure);
  }

  /** Log out everywhere: every refresh token of the user and every connected app is revoked, this device's cookie cleared. */
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.sessions.endAll(user.id);
    await this.connectors.revokeAllForUser(user.id);
    clearRefreshCookie(res, this.config.cookieSecure);
  }
}

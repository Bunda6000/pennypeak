import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Put,
} from '@nestjs/common';
import {
  type UpdateCountryData,
  updateCountrySchema,
  type UpdateCurrencyData,
  updateCurrencySchema,
  type UpdateNavBarData,
  updateNavBarSchema,
  type UserResponse,
} from '@pennypeak/shared';
import { toUserResponse } from '../auth/user-response.js';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { USERS_REPOSITORY, type UsersRepository } from '../users/users.repository.js';

/**
 * `/me` on a device: the profile and its settings. There is no password, no login and no other
 * device, so signing out everywhere and deleting the account are about the data on this phone.
 */
@Controller('me')
export class DeviceMeController {
  constructor(@Inject(USERS_REPOSITORY) private readonly users: UsersRepository) {}

  @Get()
  async me(@CurrentUser() user: AuthenticatedUser): Promise<UserResponse> {
    return this.profile(user.id);
  }

  @Put('currency')
  async setCurrency(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<UpdateCurrencyData>(updateCurrencySchema)) body: UpdateCurrencyData,
  ): Promise<UserResponse> {
    await this.users.setCurrency(user.id, body.currency);
    return this.profile(user.id);
  }

  @Put('country')
  async setCountry(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<UpdateCountryData>(updateCountrySchema)) body: UpdateCountryData,
  ): Promise<UserResponse> {
    await this.users.setCountry(user.id, body.country);
    return this.profile(user.id);
  }

  @Put('nav-bar')
  async setNavBar(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<UpdateNavBarData>(updateNavBarSchema)) body: UpdateNavBarData,
  ): Promise<UserResponse> {
    await this.users.setNavBar(user.id, body.items);
    return this.profile(user.id);
  }

  /** Erases everything on this device. The engine makes a fresh, empty person for the next start. */
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async erase(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.users.delete(user.id);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  logoutAll(): void {
    // Nothing to end: there is no session on a device.
  }

  private async profile(id: string): Promise<UserResponse> {
    const user = await this.users.findById(id);
    if (!user) throw new Error('The device user is missing');
    return toUserResponse(user);
  }
}

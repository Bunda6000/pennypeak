import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  type CurrencyCode,
  ErrorCode,
  type LoginData,
  type RegisterData,
  type UserResponse,
} from '@pennypeak/shared';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { ApiException } from '../common/api.exception.js';
import type { User } from '../users/user.entity.js';
import {
  DuplicateEmailError,
  USERS_REPOSITORY,
  type UsersRepository,
} from '../users/users.repository.js';
import { toUserResponse } from './user-response.js';
import { LoginRateLimiter } from './login-rate-limiter.js';
import { PasswordHasher } from './password-hasher.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private dummyHash: Promise<string> | undefined;

  constructor(
    @Inject(USERS_REPOSITORY) private readonly users: UsersRepository,
    private readonly hasher: PasswordHasher,
    private readonly rateLimiter: LoginRateLimiter,
  ) {}

  async register(input: RegisterData): Promise<UserResponse> {
    return toUserResponse(await this.createAccount(input));
  }

  /** Creates the account; sign-up then starts a session with it straight away (ADR-042). */
  async createAccount(input: RegisterData): Promise<User> {
    if (await this.users.findByEmail(input.email)) {
      throw emailTaken();
    }

    const passwordHash = await this.hasher.hash(input.password);
    try {
      const user = await this.users.create({
        email: input.email,
        passwordHash,
        ...(input.displayName ? { displayName: input.displayName } : {}),
        ...(input.currency ? { baseCurrency: input.currency } : {}),
        ...(input.country ? { country: input.country } : {}),
      });
      this.logger.log(`User registered: ${user.id}`);
      return user;
    } catch (error) {
      if (error instanceof DuplicateEmailError) throw emailTaken();
      throw error;
    }
  }

  /**
   * Checks the credentials. Unknown email and wrong password give the same error and take the
   * same time (a password check always runs), so the response never reveals which emails exist.
   */
  async authenticate(input: LoginData, clientIp: string): Promise<User> {
    const key = `${clientIp}|${input.email}`;
    this.rateLimiter.assertAllowed(key);

    const user = await this.users.findByEmail(input.email);
    const hash = user ? user.passwordHash : await this.getDummyHash();
    const valid = await this.hasher.verify(hash, input.password);

    if (!user || !valid) {
      this.rateLimiter.recordFailure(key);
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.InvalidCredentials,
        'Invalid email or password.',
      );
    }
    this.rateLimiter.reset(key);
    return user;
  }

  async setCurrency(userId: string, currency: CurrencyCode): Promise<UserResponse> {
    await this.users.setCurrency(userId, currency);
    return this.getProfile(userId);
  }

  async setCountry(userId: string, country: string): Promise<UserResponse> {
    await this.users.setCountry(userId, country);
    return this.getProfile(userId);
  }

  async setAiEmailBills(userId: string, on: boolean): Promise<UserResponse> {
    await this.users.setAiEmailBills(userId, on ? new Date() : null);
    return this.getProfile(userId);
  }

  async setNavBar(userId: string, items: string[]): Promise<UserResponse> {
    await this.users.setNavBar(userId, items);
    return this.getProfile(userId);
  }

  /**
   * Deletes the account and all of its data for good (Google Play's account deletion rule). The
   * password is asked again; wrong answers count towards the same limit as failed logins.
   */
  async deleteAccount(userId: string, password: string, clientIp: string): Promise<void> {
    const key = `${clientIp}|delete|${userId}`;
    this.rateLimiter.assertAllowed(key);
    const user = await this.users.findById(userId);
    if (!user) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ErrorCode.Unauthorized, 'Please log in.');
    }
    if (!(await this.hasher.verify(user.passwordHash, password))) {
      this.rateLimiter.recordFailure(key);
      // 403, not 401: the session is fine, only the password is wrong, so the app must not log out.
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        ErrorCode.InvalidCredentials,
        'That password is not right.',
        { password: 'That password is not right' },
      );
    }
    this.rateLimiter.reset(key);
    await this.users.delete(userId);
    this.logger.log(`Account deleted: ${userId}`);
  }

  async getProfile(userId: string): Promise<UserResponse> {
    const user = await this.users.findById(userId);
    if (!user) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ErrorCode.Unauthorized, 'Please log in.');
    }
    return toUserResponse(user);
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.hasher.hash(randomUUID());
    return this.dummyHash;
  }
}

/** The caller's address, for rate limits: the first hop Vercel reports, else the socket's. */
export function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first || req.ip || 'unknown';
}

function emailTaken(): ApiException {
  return new ApiException(
    HttpStatus.CONFLICT,
    ErrorCode.EmailAlreadyRegistered,
    'An account with this email already exists.',
    { email: 'An account with this email already exists' },
  );
}

import { DEFAULT_CURRENCY, isCurrencyCode, type UserResponse } from '@pennypeak/shared';
import type { User } from '../users/user.entity.js';

/** The public view of a user: never the password hash. */
export function toUserResponse(user: User): UserResponse {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    currency: isCurrencyCode(user.baseCurrency) ? user.baseCurrency : DEFAULT_CURRENCY,
    country: user.country,
    aiEmailBills: Boolean(user.aiEmailBillsAt),
    navBar: user.navBar,
  };
}

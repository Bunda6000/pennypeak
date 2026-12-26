import { countrySchema } from '../country.js';
import { z } from 'zod';
import { CURRENCY_CODES, type CurrencyCode } from '../currency.js';

export const PASSWORD_MIN_LENGTH = 10;

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .max(128, 'Password must be at most 128 characters'),
  displayName: z
    .string()
    .trim()
    .max(80, 'Name must be at most 80 characters')
    .transform((value) => value || undefined)
    .optional(),
  /** Picked on the sign-up form; the account starts in USD when it is left out (ADR-042). */
  currency: z.enum(CURRENCY_CODES).optional(),
  /** Where the person lives: helps to read dates and currencies on their bills. */
  country: countrySchema.optional(),
});

export type RegisterInput = z.input<typeof registerSchema>;
export type RegisterData = z.output<typeof registerSchema>;

/** Public view of a user. Never includes the password hash. */
export interface UserResponse {
  id: string;
  email: string;
  displayName: string | null;
  currency: CurrencyCode;
  /** Where the person lives; null until they say. */
  country: string | null;
  /** AI may read the bill emails that PennyPeak cannot read. */
  aiEmailBills: boolean;
  /** The screens pinned to the phone's bottom bar, in order. Empty means the default bar. */
  navBar: string[];
}

/** PUT /me/ai-email-bills: turn it on (which is the person's consent) or off. */
export const updateAiEmailBillsSchema = z.object({ on: z.boolean() }).strict();
export type UpdateAiEmailBillsData = z.output<typeof updateAiEmailBillsSchema>;

/** At most four screens fit the bar (the fifth slot is More); no screen twice. */
export const NAV_BAR_MAX = 4;
export const updateNavBarSchema = z.object({
  items: z
    .array(
      z
        .string()
        .regex(/^\/[a-z-]*$/, 'Not a screen')
        .max(40),
    )
    .min(1)
    .max(NAV_BAR_MAX)
    .refine((items) => new Set(items).size === items.length, 'Each screen only once'),
});
export type UpdateNavBarData = z.output<typeof updateNavBarSchema>;

/** Returns the first message per field, e.g. { password: 'Password must be…' }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path.join('.') || 'form';
    result[field] ??= issue.message;
  }
  return result;
}

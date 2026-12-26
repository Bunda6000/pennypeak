export interface User {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string | null;
  /** The currency amounts are shown in (users.base_currency). */
  baseCurrency: string;
  /** Where the person lives, "MK"; null until they say. */
  country: string | null;
  /** The screens pinned to the phone's bottom bar, in order; empty = default. */
  navBar: string[];
}

export interface NewUser {
  email: string;
  passwordHash: string;
  displayName?: string;
  /** Left out, the account starts in the default currency. */
  baseCurrency?: string;
  country?: string;
}

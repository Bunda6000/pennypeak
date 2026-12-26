import type { NewUser, User } from './user.entity.js';

export const USERS_REPOSITORY = Symbol('USERS_REPOSITORY');

/** Raised when an insert hits the unique email constraint (e.g. two sign-ups at once). */
export class DuplicateEmailError extends Error {
  constructor() {
    super('Email already registered');
  }
}

export interface UsersRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  /** Every user's id, oldest first. Only for system jobs that act for all users, one at a time. */
  listIds(): Promise<string[]>;
  setPasswordHash(id: string, passwordHash: string): Promise<void>;
  setCurrency(id: string, currency: string): Promise<void>;
  setCountry(id: string, country: string): Promise<void>;
  /** The time of the person's consent, or null to take it back. */
  setAiEmailBills(id: string, at: Date | null): Promise<void>;
  setNavBar(id: string, items: string[]): Promise<void>;
  /** @throws DuplicateEmailError */
  create(user: NewUser): Promise<User>;
  /**
   * Deletes the user and, through the database's cascades, every row that belongs to them
   * (docs/adr/040-account-deletion.md). Deleting a user that is already gone does nothing.
   */
  delete(id: string): Promise<void>;
}

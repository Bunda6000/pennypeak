import type { PushKinds } from '@pennypeak/shared';

export const PUSH_REPOSITORY = Symbol('PUSH_REPOSITORY');

export interface StoredSubscription {
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  language: string;
  /** IANA time zone of the device. */
  timeZone: string;
}

export interface PushRepository {
  /** Adds the device, or moves it to this user (and refreshes its keys) when its address is known. */
  save(userId: string, subscription: Omit<StoredSubscription, 'userId'>): Promise<void>;
  /** Removes one of this user's devices. Another user's device is never touched. */
  remove(userId: string, endpoint: string): Promise<void>;
  /** Removes a device the push service says is gone, whoever owned it. */
  removeEndpoint(endpoint: string): Promise<void>;
  listForUser(userId: string): Promise<StoredSubscription[]>;
  /** Every device, for the daily job. */
  listAll(): Promise<StoredSubscription[]>;
  /** Which notifications the person wants. */
  kinds(userId: string): Promise<PushKinds>;
  setKinds(userId: string, kinds: PushKinds): Promise<void>;
  /** Has a notification named this category in this month ("YYYY-MM")? One a month is enough. */
  wasNamed(userId: string, categoryId: string, month: string): Promise<boolean>;
  setNamed(userId: string, categoryId: string, month: string): Promise<void>;
}

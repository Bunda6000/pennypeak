import type { PushKinds } from '@pennypeak/shared';
import type { PushRepository, StoredSubscription } from '../push/push.repository.js';
import type { PushMessage, PushOutcome, PushSender } from '../push/push.sender.js';

export class InMemoryPush implements PushRepository {
  readonly rows: StoredSubscription[] = [];
  readonly chosen = new Map<string, PushKinds>();

  async kinds(userId: string): Promise<PushKinds> {
    return (
      this.chosen.get(userId) ?? {
        newBills: true,
        dueSoon: true,
        coachNotes: true,
        weekly: true,
        limits: true,
      }
    );
  }
  readonly named = new Set<string>();
  async wasNamed(userId: string, categoryId: string, month: string): Promise<boolean> {
    return this.named.has(`${userId} ${categoryId} ${month}`);
  }
  async setNamed(userId: string, categoryId: string, month: string): Promise<void> {
    this.named.add(`${userId} ${categoryId} ${month}`);
  }
  async setKinds(userId: string, kinds: PushKinds): Promise<void> {
    this.chosen.set(userId, kinds);
  }

  async save(userId: string, s: Omit<StoredSubscription, 'userId'>): Promise<void> {
    const at = this.rows.findIndex((r) => r.endpoint === s.endpoint);
    const row = { userId, ...s };
    if (at >= 0) this.rows[at] = row;
    else this.rows.push(row);
  }
  async remove(userId: string, endpoint: string): Promise<void> {
    const keep = this.rows.filter((r) => !(r.userId === userId && r.endpoint === endpoint));
    this.rows.splice(0, this.rows.length, ...keep);
  }
  async removeEndpoint(endpoint: string): Promise<void> {
    const keep = this.rows.filter((r) => r.endpoint !== endpoint);
    this.rows.splice(0, this.rows.length, ...keep);
  }
  async listForUser(userId: string): Promise<StoredSubscription[]> {
    return this.rows.filter((r) => r.userId === userId);
  }
  async listAll(): Promise<StoredSubscription[]> {
    return [...this.rows];
  }
}

/** Records what would have been sent; `outcomes` says what each endpoint answers (default: sent). */
export class FakePushSender implements PushSender {
  readonly sent: { endpoint: string; message: PushMessage }[] = [];
  outcomes = new Map<string, PushOutcome>();
  key: string | null = 'test-public-key';

  publicKey(): string | null {
    return this.key;
  }
  async send(subscription: StoredSubscription, message: PushMessage): Promise<PushOutcome> {
    this.sent.push({ endpoint: subscription.endpoint, message });
    return this.outcomes.get(subscription.endpoint) ?? 'sent';
  }
}

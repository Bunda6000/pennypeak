import type {
  InboxEmailRecord,
  InboxUndo,
  InboxRepository,
  NewInboxEmail,
  ReadFields,
} from '../inbound-email/inbox.repository.js';

const sameAmount = (a: NewInboxEmail, b: NewInboxEmail) =>
  a.foreign?.currency === b.foreign?.currency &&
  (b.foreign ? a.foreign?.amountMinor === b.foreign.amountMinor : a.amountMinor === b.amountMinor);

/** Keeps each user's inbox emails apart, like the database's user_id filter does. */
export class InMemoryInbox implements InboxRepository {
  readonly rows: (InboxEmailRecord & { userId: string })[] = [];
  readonly tokens = new Map<string, string>();
  private counter = 0;

  tokenFor(userId: string): Promise<string> {
    let token = this.tokens.get(userId);
    if (!token) {
      token = `tok${String(this.tokens.size + 1).padStart(8, '0')}`;
      this.tokens.set(userId, token);
    }
    return Promise.resolve(token);
  }

  readonly used = new Set<string>();

  renewToken(userId: string): Promise<string> {
    this.counter += 1;
    const token = `new${String(this.counter).padStart(8, '0')}`;
    this.tokens.set(userId, token);
    this.used.delete(userId);
    return Promise.resolve(token);
  }

  addressUsed(userId: string): Promise<boolean> {
    return Promise.resolve(this.used.has(userId));
  }

  markAddressUsed(userId: string): Promise<void> {
    this.used.add(userId);
    return Promise.resolve();
  }

  findUserIdByToken(token: string): Promise<string | null> {
    for (const [userId, t] of this.tokens) if (t === token) return Promise.resolve(userId);
    return Promise.resolve(null);
  }

  create(userId: string, email: NewInboxEmail): Promise<InboxEmailRecord> {
    this.counter += 1;
    const row = {
      ...email,
      userId,
      id: `inbox-${this.counter}`,
      receivedAt: new Date(Date.UTC(2026, 11, 8, 12, 0, this.counter)).toISOString(),
      status: 'pending' as const,
      ai: null,
      obligationId: null,
      undo: null,
    };
    this.rows.push(row);
    return Promise.resolve(row);
  }

  hasSource(userId: string, sourceId: string): Promise<boolean> {
    return Promise.resolve(this.rows.some((r) => r.userId === userId && r.sourceId === sourceId));
  }

  saveAiAnswer(userId: string, id: string, read: ReadFields | null): Promise<void> {
    const row = this.rows.find((r) => r.userId === userId && r.id === id && r.status === 'pending');
    if (row) Object.assign(row, read ? { ...read, ai: 'read' } : { ai: 'nothing' });
    return Promise.resolve();
  }

  existsSame(userId: string, email: NewInboxEmail, exceptId?: string): Promise<boolean> {
    if (!email.reference && email.paidItems.length === 0) {
      return Promise.resolve(
        this.rows.some(
          (r) =>
            r.id !== exceptId &&
            r.userId === userId &&
            r.fromAddress === email.fromAddress &&
            r.subject === email.subject &&
            r.kind === email.kind &&
            sameAmount(r, email) &&
            r.dueDate === email.dueDate &&
            r.paidOn === email.paidOn,
        ),
      );
    }
    return Promise.resolve(
      this.rows.some(
        (r) =>
          r.id !== exceptId &&
          r.userId === userId &&
          r.status !== 'ignored' &&
          r.kind === email.kind &&
          r.sender === email.sender &&
          r.reference === email.reference &&
          sameAmount(r, email) &&
          r.paidOn === email.paidOn,
      ),
    );
  }

  listPending(userId: string): Promise<InboxEmailRecord[]> {
    return Promise.resolve(
      this.rows
        .filter((r) => r.userId === userId && r.status === 'pending')
        .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    );
  }

  find(userId: string, id: string): Promise<InboxEmailRecord | null> {
    return Promise.resolve(this.rows.find((r) => r.userId === userId && r.id === id) ?? null);
  }

  finish(
    userId: string,
    id: string,
    status: 'applied' | 'ignored',
    obligationId: string | null,
    undo?: InboxUndo,
  ): Promise<boolean> {
    const row = this.rows.find((r) => r.userId === userId && r.id === id);
    if (!row || row.status !== 'pending') return Promise.resolve(false);
    row.status = status;
    row.obligationId = obligationId;
    row.undo = undo ?? null;
    return Promise.resolve(true);
  }

  listAutomatic(userId: string): Promise<InboxEmailRecord[]> {
    return Promise.resolve(
      this.rows.filter((r) => r.userId === userId && r.status === 'applied' && r.undo).reverse(),
    );
  }

  reopen(userId: string, id: string): Promise<boolean> {
    const row = this.rows.find((r) => r.userId === userId && r.id === id);
    if (!row || row.status !== 'applied' || !row.undo) return Promise.resolve(false);
    Object.assign(row, { status: 'pending', obligationId: null, undo: null });
    return Promise.resolve(true);
  }

  knownObligation(
    userId: string,
    sender: string,
    customerRef: string | null,
    fromAddress: string,
  ): Promise<string | null> {
    const hit = this.rows
      .filter(
        (r) =>
          r.userId === userId &&
          r.status === 'applied' &&
          r.obligationId &&
          (customerRef
            ? r.sender === sender && r.customerRef === customerRef
            : r.fromAddress === fromAddress),
      )
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0];
    return Promise.resolve(hit?.obligationId ?? null);
  }

  senderHistory(userId: string, fromAddress: string) {
    const mine = this.rows.filter((r) => r.userId === userId && r.fromAddress === fromAddress);
    return Promise.resolve({
      applied: mine.filter((r) => r.status === 'applied').length,
      ignored: mine.filter((r) => r.status === 'ignored').length,
    });
  }

  readonly trusted: { userId: string; fromAddress: string }[] = [];

  deletePending(userId: string): Promise<void> {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const row = this.rows[i]!;
      if (row.userId === userId && row.status === 'pending') this.rows.splice(i, 1);
    }
    return Promise.resolve();
  }

  listTrusted(userId: string): Promise<string[]> {
    return Promise.resolve(
      this.trusted
        .filter((t) => t.userId === userId)
        .map((t) => t.fromAddress)
        .sort(),
    );
  }

  trust(userId: string, fromAddress: string): Promise<void> {
    if (!this.trusted.some((t) => t.userId === userId && t.fromAddress === fromAddress)) {
      this.trusted.push({ userId, fromAddress });
    }
    return Promise.resolve();
  }

  untrust(userId: string, fromAddress: string): Promise<void> {
    const i = this.trusted.findIndex((t) => t.userId === userId && t.fromAddress === fromAddress);
    if (i >= 0) this.trusted.splice(i, 1);
    return Promise.resolve();
  }
}

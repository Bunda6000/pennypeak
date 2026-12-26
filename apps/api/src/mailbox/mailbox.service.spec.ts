import { beforeEach, describe, expect, it } from 'vitest';
import type { InboundEmailService } from '../inbound-email/inbound-email.service.js';
import { FakeClock } from '../testing/fakes.js';
import { MailAccessRevoked, type MailMessage, type MailProvider } from './mail-provider.js';
import type { MailboxRecord, MailboxRepository, NewMailbox } from './mailbox.repository.js';
import { MailboxService } from './mailbox.service.js';
import { GmailProvider, bodyText } from './gmail.provider.js';
import { OutlookProvider } from './outlook.provider.js';
import { TokenCipher } from './token-cipher.js';

const A = 'user-a';
const SECRET = 'a-test-secret-that-is-at-least-32-characters-long';

class FakeRepo implements MailboxRepository {
  rows = new Map<string, MailboxRecord>();
  find(userId: string) {
    return Promise.resolve(this.rows.get(userId) ?? null);
  }
  save(userId: string, m: NewMailbox) {
    const row: MailboxRecord = {
      ...m,
      id: `m-${userId}`,
      userId,
      status: 'active',
      lastSyncedAt: null,
      createdAt: new Date('2026-11-08T00:00:00Z'),
    };
    this.rows.set(userId, row);
    return Promise.resolve(row);
  }
  setStatus(userId: string, status: MailboxRecord['status']) {
    const r = this.rows.get(userId);
    if (r) r.status = status;
    return Promise.resolve();
  }
  setToken(userId: string, enc: string) {
    const r = this.rows.get(userId);
    if (r) r.refreshTokenEnc = enc;
    return Promise.resolve();
  }
  markSynced(userId: string, until: Date, at: Date) {
    const r = this.rows.get(userId);
    if (r) Object.assign(r, { syncedUntil: until, lastSyncedAt: at });
    return Promise.resolve();
  }
  remove(userId: string) {
    this.rows.delete(userId);
    return Promise.resolve();
  }
  listActiveUserIds() {
    return Promise.resolve(
      [...this.rows.values()].filter((r) => r.status === 'active').map((r) => r.userId),
    );
  }
}

class FakeProvider implements MailProvider {
  readonly id = 'outlook' as const;
  isConfigured = true;
  messages: MailMessage[] = [];
  revoked = false;
  rotateTo: string | null = null;
  asked: { token: string; since: Date }[] = [];
  configured = () => this.isConfigured;
  authorizeUrl = (state: string) => `https://login.example/authorize?state=${state}`;
  exchange = () => Promise.resolve({ refreshToken: 'refresh-1', email: 'me@outlook.com' });
  fetchSince(token: string, since: Date) {
    this.asked.push({ token, since });
    if (this.revoked) return Promise.reject(new MailAccessRevoked('gone'));
    return Promise.resolve({ messages: this.messages, refreshToken: this.rotateTo ?? token });
  }
}

let repo: FakeRepo;
let provider: FakeProvider;
let stored: { userId: string; subject: string }[];
let purged: string[];
let service: MailboxService;
let cipher: TokenCipher;
const clock = new FakeClock(); // 2026-11-08

const emails = {
  store: (userId: string, input: { subject: string }) => {
    stored.push({ userId, subject: input.subject });
    return Promise.resolve(!input.subject.startsWith('skip'));
  },
  discardPending: (userId: string) => {
    purged.push(userId);
    return Promise.resolve();
  },
} as unknown as InboundEmailService;

const message = (subject: string, at: string): MailMessage => ({
  from: 'bills@x.mk',
  subject,
  text: 'body',
  pdfs: [],
  receivedAt: new Date(at),
});

async function connect(days: 30 | 90 = 30) {
  const { url } = service.start(A, 'outlook', days);
  const state = new URL(url).searchParams.get('state')!;
  return { state, ok: await service.complete('outlook', 'code-1', state) };
}

beforeEach(() => {
  repo = new FakeRepo();
  provider = new FakeProvider();
  stored = [];
  purged = [];
  cipher = new TokenCipher(SECRET);
  service = new MailboxService(repo, [provider], cipher, emails, clock);
});

describe('connecting', () => {
  it('is not offered until the provider and the key are set up', async () => {
    provider.isConfigured = false;
    expect((await service.status(A)).available).toEqual([]);
    expect(() => service.start(A, 'outlook', 30)).toThrow();
    const noKey = new MailboxService(repo, [new FakeProvider()], null, emails, clock);
    expect((await noKey.status(A)).available).toEqual([]);
  });

  it('keeps the refresh token encrypted and reads from the chosen look-back', async () => {
    expect((await connect(90)).ok).toBe(true);
    const row = repo.rows.get(A)!;
    expect(row.refreshTokenEnc).not.toContain('refresh-1');
    expect(cipher.decrypt(row.refreshTokenEnc)).toBe('refresh-1');
    const ninetyDays = clock.now().getTime() - 90 * 86_400_000;
    expect(provider.asked[0]!.since.getTime()).toBeLessThanOrEqual(ninetyDays);
    expect(provider.asked[0]!.since.getTime()).toBeGreaterThan(ninetyDays - 10 * 60_000);
    expect(await service.status(A)).toMatchObject({
      available: ['outlook'],
      connection: { provider: 'outlook', email: 'me@outlook.com', status: 'active' },
    });
  });

  it('rejects a sign-in that was not started here, was changed or is too old', async () => {
    expect(await service.complete('outlook', 'c', 'not-a-state')).toBe(false);
    const { url } = service.start(A, 'outlook', 30);
    const state = new URL(url).searchParams.get('state')!;
    expect(await service.complete('outlook', 'c', `${state}x`)).toBe(false);
    const old = cipher.signState(A, clock.now().getTime() - 1);
    expect(await service.complete('outlook', 'c', old)).toBe(false);
    expect(repo.rows.size).toBe(0);
  });
});

describe('checking the mailbox', () => {
  it('keeps what the app reads as bills and moves the start forward', async () => {
    await connect();
    provider.messages = [
      message('Invoice', '2026-11-07T10:00:00Z'),
      message('skip promo', '2026-11-07T11:00:00Z'),
    ];
    stored = [];
    expect(await service.sync(A)).toEqual({ added: 1 });
    expect(stored.map((s) => s.subject)).toEqual(['Invoice', 'skip promo']);
    const row = repo.rows.get(A)!;
    expect(row.syncedUntil.toISOString()).toBe(clock.now().toISOString());
    expect(row.lastSyncedAt).not.toBeNull();
  });

  it('saves a refresh token the provider rotated', async () => {
    await connect();
    provider.rotateTo = 'refresh-2';
    await service.sync(A);
    expect(cipher.decrypt(repo.rows.get(A)!.refreshTokenEnc)).toBe('refresh-2');
  });

  it('marks the connection expired when the provider refuses it, and stops checking', async () => {
    await connect();
    provider.revoked = true;
    expect(await service.sync(A)).toEqual({ added: 0 });
    expect(repo.rows.get(A)!.status).toBe('expired');
    provider.asked = [];
    await service.sync(A);
    expect(provider.asked).toHaveLength(0);
    await expect(service.setStatus(A, 'active')).rejects.toThrow();
  });

  it('does nothing while paused', async () => {
    await connect();
    provider.asked = [];
    await service.setStatus(A, 'paused');
    expect(await service.sync(A)).toEqual({ added: 0 });
    expect(provider.asked).toHaveLength(0);
  });

  it('checks every active mailbox on schedule', async () => {
    await connect();
    repo.rows.set('user-b', { ...repo.rows.get(A)!, userId: 'user-b', status: 'paused' });
    provider.messages = [message('Invoice', '2026-11-07T10:00:00Z')];
    expect(await service.syncAll()).toEqual({ mailboxes: 1, added: 1, failed: 0 });
  });
});

describe('disconnecting', () => {
  it('forgets the token and optionally the emails waiting for review', async () => {
    await connect();
    await service.disconnect(A, false);
    expect(repo.rows.size).toBe(0);
    expect(purged).toEqual([]);
    await connect();
    await service.disconnect(A, true);
    expect(purged).toEqual([A]);
  });
});

describe('token cipher', () => {
  it('gives a different sealed value each time and refuses a tampered one', () => {
    const a = cipher.encrypt('secret');
    expect(a).not.toBe(cipher.encrypt('secret'));
    const [iv, tag, body] = a.split('.');
    const flipped = Buffer.from(body!, 'base64url');
    flipped[0] = flipped[0]! ^ 1;
    expect(() => cipher.decrypt(`${iv}.${tag}.${flipped.toString('base64url')}`)).toThrow();
    expect(() => new TokenCipher('another-key-that-is-long-enough-1234567').decrypt(a)).toThrow();
  });

  it('is off without a long enough key', () => {
    expect(TokenCipher.fromEnv({ MAILBOX_TOKEN_KEY: 'short' })).toBeNull();
    expect(TokenCipher.fromEnv({ MAILBOX_TOKEN_KEY: SECRET })).not.toBeNull();
  });
});

describe('Outlook provider', () => {
  const env = { MICROSOFT_CLIENT_ID: 'id', MICROSOFT_CLIENT_SECRET: 'sec' } as NodeJS.ProcessEnv;
  const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

  it('asks for read-only access', () => {
    const url = new URL(new OutlookProvider(env).authorizeUrl('s'));
    const scope = url.searchParams.get('scope')!;
    expect(scope).toContain('Mail.Read');
    expect(scope).not.toMatch(/ReadWrite|Send/);
    expect(url.searchParams.get('state')).toBe('s');
  });

  it('is not configured without a client id and secret', () => {
    expect(new OutlookProvider({} as NodeJS.ProcessEnv).configured()).toBe(false);
    expect(new OutlookProvider(env).configured()).toBe(true);
  });

  it('reads messages oldest first and follows the provider to the next page', async () => {
    const calls: string[] = [];
    const http = ((input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/token')) return json({ access_token: 'at', refresh_token: 'rt2' });
      if (url.includes('page2')) {
        return json({
          value: [
            {
              subject: 'B',
              receivedDateTime: '2026-11-02T00:00:00Z',
              from: { emailAddress: { address: 'b@x.mk' } },
              body: { content: 'bb' },
            },
          ],
        });
      }
      return json({
        value: [
          {
            subject: 'A',
            receivedDateTime: '2026-11-01T00:00:00Z',
            from: { emailAddress: { address: 'a@x.mk' } },
            body: { content: 'aa' },
          },
        ],
        '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/messages?page2',
      });
    }) as typeof fetch;
    const out = await new OutlookProvider(env, http).fetchSince('rt', new Date('2026-10-01'), 100);
    expect(out.messages.map((m) => m.subject)).toEqual(['A', 'B']);
    expect(out.refreshToken).toBe('rt2');
    expect(calls.some((c) => c.includes('receivedDateTime%20gt'))).toBe(true);
  });

  it('treats a refused sign-in as revoked access', async () => {
    const http = (() => json({ error: 'invalid_grant' }, 400)) as typeof fetch;
    await expect(
      new OutlookProvider(env, http).fetchSince('rt', new Date(), 10),
    ).rejects.toBeInstanceOf(MailAccessRevoked);
  });
});

describe('Gmail provider', () => {
  const env = { GMAIL_CLIENT_ID: 'id', GMAIL_CLIENT_SECRET: 'sec' } as NodeJS.ProcessEnv;
  const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
  const b64 = (text: string) => Buffer.from(text).toString('base64url');

  it('asks for read-only access and a refresh token', () => {
    const url = new URL(new GmailProvider(env).authorizeUrl('s'));
    expect(url.searchParams.get('scope')).toContain('gmail.readonly');
    expect(url.searchParams.get('scope')).not.toMatch(/modify|send|mail\.google\.com/);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('redirect_uri')).toContain('/mailbox/gmail/callback');
  });

  it('is configured only with a client id and secret', () => {
    expect(new GmailProvider({} as NodeJS.ProcessEnv).configured()).toBe(false);
    expect(new GmailProvider(env).configured()).toBe(true);
  });

  it('prefers plain text and falls back to the HTML turned into text', () => {
    const both = {
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/html', body: { data: b64('<p>html</p>') } },
        { mimeType: 'text/plain', body: { data: b64('plain') } },
      ],
    };
    expect(bodyText(both)).toBe('plain');
    expect(
      bodyText({ mimeType: 'text/html', body: { data: b64('<p>Hello <b>there</b></p>') } }),
    ).toContain('Hello');
    expect(bodyText(undefined)).toBe('');
  });

  it('lists new mail, reads it oldest first and carries the headers', async () => {
    const urls: string[] = [];
    const http = ((input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('oauth2.googleapis.com')) return json({ access_token: 'at' });
      if (url.includes('/messages?')) return json({ messages: [{ id: 'new' }, { id: 'old' }] });
      const id = url.includes('/old') ? 'old' : 'new';
      return json({
        internalDate: String(id === 'old' ? 1_000 : 2_000),
        payload: {
          mimeType: 'text/plain',
          body: { data: b64(`body ${id}`) },
          headers: [
            { name: 'From', value: 'Bills <b@x.mk>' },
            { name: 'Subject', value: `s ${id}` },
          ],
        },
      });
    }) as typeof fetch;
    const out = await new GmailProvider(env, http).fetchSince('rt', new Date('2026-11-01'), 10);
    expect(out.messages.map((m) => m.subject)).toEqual(['s old', 's new']);
    expect(out.messages[0]).toMatchObject({ from: 'Bills <b@x.mk>', text: 'body old' });
    expect(out.refreshToken).toBe('rt');
    expect(urls.some((u) => u.includes('after%3A'))).toBe(true);
  });

  it('names the PDFs, also inside a forwarded message, and downloads one only when asked', async () => {
    const urls: string[] = [];
    const pdf = { mimeType: 'application/pdf', filename: 'bill.pdf' };
    const http = ((input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('oauth2.googleapis.com')) return json({ access_token: 'at' });
      if (url.includes('/messages?')) return json({ messages: [{ id: 'm1' }] });
      if (url.includes('/attachments/')) return json({ data: b64('%PDF-1') });
      return json({
        internalDate: '1000',
        payload: {
          mimeType: 'multipart/mixed',
          parts: [
            { mimeType: 'image/png', filename: 'logo.png', body: { attachmentId: 'a0' } },
            { mimeType: 'multipart/mixed', parts: [{ ...pdf, body: { attachmentId: 'a1' } }] },
            { ...pdf, filename: 'huge.pdf', body: { attachmentId: 'a2', size: 50_000_000 } },
          ],
        },
      });
    }) as typeof fetch;
    const { messages } = await new GmailProvider(env, http).fetchSince('rt', new Date(), 10);
    const pdfs = messages[0]!.pdfs;
    expect(pdfs.map((p) => p.fileName)).toEqual(['bill.pdf', 'huge.pdf']);
    expect(urls.some((u) => u.includes('/attachments/'))).toBe(false);
    expect(Buffer.from((await pdfs[0]!.load())!).toString()).toBe('%PDF-1');
    expect(urls.at(-1)).toContain('/messages/m1/attachments/a1');
    expect(await pdfs[1]!.load()).toBeNull();
  });

  it('treats a refused refresh token as revoked access', async () => {
    const http = (() => json({ error: 'invalid_grant' }, 400)) as typeof fetch;
    await expect(
      new GmailProvider(env, http).fetchSince('rt', new Date(), 10),
    ).rejects.toBeInstanceOf(MailAccessRevoked);
  });
});

describe('Outlook attachments', () => {
  it('asks for them only when a message has some, and downloads one only when asked', async () => {
    const env = { MICROSOFT_CLIENT_ID: 'id', MICROSOFT_CLIENT_SECRET: 's' } as NodeJS.ProcessEnv;
    const urls: string[] = [];
    const message = (id: string, hasAttachments: boolean) => ({
      id,
      hasAttachments,
      receivedDateTime: '2026-12-01T00:00:00Z',
    });
    const http = (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/token')) return Response.json({ access_token: 'at' });
      if (url.endsWith('/$value')) return new Response('%PDF-1');
      if (url.includes('/attachments?')) {
        return Response.json({
          value: [
            { id: 'a1', name: 'bill.PDF', contentType: 'application/octet-stream', size: 10 },
            { id: 'a2', name: 'photo.jpg', contentType: 'image/jpeg', size: 10 },
          ],
        });
      }
      return Response.json({ value: [message('m1', false), message('m2', true)] });
    }) as typeof fetch;
    const out = await new OutlookProvider(env, http).fetchSince('rt', new Date(), 10);
    expect(out.messages.map((m) => m.pdfs.map((p) => p.fileName))).toEqual([[], ['bill.PDF']]);
    expect(urls.filter((u) => u.includes('/attachments'))).toHaveLength(1);
    const data = await out.messages[1]!.pdfs[0]!.load();
    expect(Buffer.from(data!).toString()).toBe('%PDF-1');
    expect(urls.at(-1)).toContain('/me/messages/m2/attachments/a1/$value');
  });
});

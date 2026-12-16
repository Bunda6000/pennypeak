import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ClientRegistry } from './client-registry.js';
import { Clock } from '../common/clock.js';
import type {
  ConnectorScope,
  CodeRecord,
  ConnectorRepository,
  GrantRecord,
  TokenHashes,
} from './connector.repository.js';
import {
  ConnectorService,
  OAuthError,
  REFRESH_TTL_MS,
  isAllowedRedirect,
} from './connector.service.js';

class FakeRepo implements ConnectorRepository {
  codes: (CodeRecord & { codeHash: string; expiresAt: Date; used: boolean })[] = [];
  grants: (GrantRecord & TokenHashes)[] = [];
  async createCode(c: Parameters<ConnectorRepository['createCode']>[0]) {
    this.codes.push({ ...c, id: randomUUID(), used: false });
  }
  async consumeCode(codeHash: string, now: Date) {
    const c = this.codes.find((x) => x.codeHash === codeHash && !x.used && x.expiresAt > now);
    if (!c) return null;
    c.used = true;
    return c;
  }
  async createGrant(
    userId: string,
    client: { id: string; name: string; scope: ConnectorScope },
    t: TokenHashes,
  ) {
    this.grants.push({
      ...t,
      id: randomUUID(),
      userId,
      clientId: client.id,
      clientName: client.name,
      scope: client.scope,
      createdAt: new Date(),
      lastUsedAt: null,
      revokedAt: null,
    });
  }
  async findGrantByAccessHash(h: string) {
    return this.grants.find((g) => g.accessHash === h) ?? null;
  }
  async findGrantByRefreshHash(h: string) {
    return this.grants.find((g) => g.refreshHash === h) ?? null;
  }
  async rotate(id: string, t: TokenHashes) {
    Object.assign(
      this.grants.find((g) => g.id === id)!,
      t,
    );
  }
  async touch(id: string, at: Date) {
    this.grants.find((g) => g.id === id)!.lastUsedAt = at;
  }
  async listGrants(userId: string) {
    return this.grants.filter((g) => g.userId === userId && !g.revokedAt);
  }
  async revoke(userId: string, id: string, at: Date) {
    const g = this.grants.find((x) => x.id === id && x.userId === userId && !x.revokedAt);
    if (g) g.revokedAt = at;
    return !!g;
  }
  async revokeAllForUser(userId: string, at: Date) {
    this.grants.filter((g) => g.userId === userId).forEach((g) => (g.revokedAt = at));
  }
  async deleteStale() {}
}

class TestClock extends Clock {
  current = new Date('2026-12-16T10:00:00Z');
  override now() {
    return new Date(this.current);
  }
}

const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'a'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

async function setup() {
  const repo = new FakeRepo();
  const clock = new TestClock();
  const service = new ConnectorService(
    repo,
    clock,
    new ClientRegistry(new TextEncoder().encode('x'.repeat(40))),
  );
  const client = await service.register({ client_name: 'Claude', redirect_uris: [REDIRECT] });
  const approve = async (userId = 'u1', scope?: string) => {
    const { redirectTo } = await service.approve(userId, {
      scope,
      clientId: client.client_id,
      redirectUri: REDIRECT,
      codeChallenge: CHALLENGE,
      codeChallengeMethod: 'S256',
      state: 'xyz',
    });
    return new URL(redirectTo).searchParams;
  };
  const exchange = (code: string, over: Record<string, string> = {}) =>
    service.token({
      grant_type: 'authorization_code',
      code,
      code_verifier: VERIFIER,
      client_id: client.client_id,
      redirect_uri: REDIRECT,
      ...over,
    });
  return { repo, clock, service, client, approve, exchange };
}

describe('registration', () => {
  it('accepts https and localhost redirects only', () => {
    expect(isAllowedRedirect('https://chatgpt.com/cb')).toBe(true);
    expect(isAllowedRedirect('http://localhost:3000/cb')).toBe(true);
    expect(isAllowedRedirect('http://evil.example/cb')).toBe(false);
    expect(isAllowedRedirect('javascript:alert(1)')).toBe(false);
    expect(isAllowedRedirect('https://a.example/cb#frag')).toBe(false);
  });

  it('only accepts client ids this server made', async () => {
    const { service, client } = await setup();
    const [body] = client.client_id.split('.');
    const forged = `${body}.${'A'.repeat(43)}`;
    await expect(service.describeRequest(forged, REDIRECT)).rejects.toMatchObject({
      error: 'invalid_client',
    });
    await expect(service.describeRequest(client.client_id, REDIRECT)).resolves.toEqual({
      clientName: 'Claude',
    });
  });

  it('rejects a missing name or bad redirect addresses', async () => {
    const { service } = await setup();
    await expect(service.register({ redirect_uris: [REDIRECT] })).rejects.toBeInstanceOf(
      OAuthError,
    );
    await expect(
      service.register({ client_name: 'X', redirect_uris: ['http://evil.example'] }),
    ).rejects.toMatchObject({
      error: 'invalid_redirect_uri',
    });
    await expect(service.register({ client_name: 'X', redirect_uris: [] })).rejects.toBeInstanceOf(
      OAuthError,
    );
  });
});

describe('authorize and token', () => {
  it('walks the whole flow and returns the state', async () => {
    const { approve, exchange, service } = await setup();
    const params = await approve();
    expect(params.get('state')).toBe('xyz');
    const tokens = await exchange(params.get('code')!);
    expect(tokens).toMatchObject({ token_type: 'Bearer', scope: 'read', expires_in: 3600 });
    const grant = await service.authenticate(tokens.access_token);
    expect(grant?.userId).toBe('u1');
  });

  it('refuses an unregistered redirect address and a plain PKCE challenge', async () => {
    const { service, client } = await setup();
    const base = {
      clientId: client.client_id,
      codeChallenge: CHALLENGE,
      codeChallengeMethod: 'S256',
    };
    await expect(
      service.approve('u1', { ...base, redirectUri: 'https://evil.example/cb' }),
    ).rejects.toMatchObject({
      error: 'invalid_redirect_uri',
    });
    await expect(
      service.approve('u1', { ...base, redirectUri: REDIRECT, codeChallengeMethod: 'plain' }),
    ).rejects.toMatchObject({ error: 'invalid_request' });
    await expect(
      service.approve('u1', { ...base, clientId: 'nope.nope', redirectUri: REDIRECT }),
    ).rejects.toMatchObject({
      error: 'invalid_client',
    });
  });

  it('uses a code once only', async () => {
    const { approve, exchange } = await setup();
    const code = (await approve()).get('code')!;
    await exchange(code);
    await expect(exchange(code)).rejects.toMatchObject({ error: 'invalid_grant' });
  });

  it('rejects a wrong verifier, redirect address or client', async () => {
    const { approve, exchange } = await setup();
    const cases: Record<string, string>[] = [
      { code_verifier: 'b'.repeat(43) },
      { redirect_uri: 'https://claude.ai/other' },
      { client_id: 'forged.signature' },
    ];
    for (const over of cases) {
      const code = (await approve()).get('code')!;
      await expect(exchange(code, over)).rejects.toMatchObject({ error: 'invalid_grant' });
    }
  });

  it('rejects an expired code', async () => {
    const { approve, exchange, clock } = await setup();
    const code = (await approve()).get('code')!;
    clock.current = new Date(clock.current.getTime() + 6 * 60 * 1000);
    await expect(exchange(code)).rejects.toMatchObject({ error: 'invalid_grant' });
  });

  it('rejects an unknown grant type', async () => {
    const { service } = await setup();
    await expect(service.token({ grant_type: 'password' })).rejects.toMatchObject({
      error: 'unsupported_grant_type',
    });
  });
});

describe('tokens', () => {
  it('stops working after an hour, and a refresh gives a new pair and retires the old one', async () => {
    const { approve, exchange, service, clock } = await setup();
    const first = await exchange((await approve()).get('code')!);
    clock.current = new Date(clock.current.getTime() + 61 * 60 * 1000);
    expect(await service.authenticate(first.access_token)).toBeNull();

    const second = await service.token({
      grant_type: 'refresh_token',
      refresh_token: first.refresh_token,
    });
    expect((await service.authenticate(second.access_token))?.userId).toBe('u1');
    await expect(
      service.token({ grant_type: 'refresh_token', refresh_token: first.refresh_token }),
    ).rejects.toMatchObject({ error: 'invalid_grant' });
  });

  it('refuses a refresh token after 30 days', async () => {
    const { approve, exchange, service, clock } = await setup();
    const first = await exchange((await approve()).get('code')!);
    clock.current = new Date(clock.current.getTime() + REFRESH_TTL_MS + 1000);
    await expect(
      service.token({ grant_type: 'refresh_token', refresh_token: first.refresh_token }),
    ).rejects.toMatchObject({ error: 'invalid_grant' });
  });

  it('stores only hashes', async () => {
    const { approve, exchange, repo } = await setup();
    const tokens = await exchange((await approve()).get('code')!);
    const stored = JSON.stringify(repo.grants);
    expect(stored).not.toContain(tokens.access_token);
    expect(stored).not.toContain(tokens.refresh_token);
  });
});

describe('disconnecting', () => {
  it('revoking one grant ends its tokens, and only the owner can revoke it', async () => {
    const { approve, exchange, service } = await setup();
    const tokens = await exchange((await approve('u1')).get('code')!);
    const [grant] = await service.listGrants('u1');
    expect(await service.revoke('u2', grant!.id)).toBe(false);
    expect(await service.revoke('u1', grant!.id)).toBe(true);
    expect(await service.authenticate(tokens.access_token)).toBeNull();
    await expect(
      service.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token }),
    ).rejects.toMatchObject({ error: 'invalid_grant' });
    expect(await service.listGrants('u1')).toHaveLength(0);
  });

  it('logging out everywhere revokes every grant of that person only', async () => {
    const { approve, exchange, service } = await setup();
    const mine = await exchange((await approve('u1')).get('code')!);
    const other = await exchange((await approve('u2')).get('code')!);
    await service.revokeAllForUser('u1');
    expect(await service.authenticate(mine.access_token)).toBeNull();
    expect((await service.authenticate(other.access_token))?.userId).toBe('u2');
  });
});

describe('access levels', () => {
  it('defaults to read only and carries the chosen level from the code to the grant and refresh', async () => {
    const a = await setup();
    const plain = await a.exchange((await a.approve()).get('code')!);
    expect(plain.scope).toBe('read');
    expect((await a.service.authenticate(plain.access_token))?.scope).toBe('read');

    const b = await setup();
    const full = await b.exchange((await b.approve('u1', 'full')).get('code')!);
    expect(full.scope).toBe('full');
    expect((await b.service.authenticate(full.access_token))?.scope).toBe('full');
    const again = await b.service.token({
      grant_type: 'refresh_token',
      refresh_token: full.refresh_token,
    });
    expect(again.scope).toBe('full');
    expect((await b.service.authenticate(again.access_token))?.scope).toBe('full');
  });

  it('refuses a level it does not know', async () => {
    const { approve } = await setup();
    await expect(approve('u1', 'admin')).rejects.toMatchObject({ error: 'invalid_request' });
  });
});

import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { E2eHarness } from '../testing/e2e.js';

const e2e = new E2eHarness('@connector-test.example');
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'v'.repeat(50);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

beforeAll(() => e2e.start());
afterAll(() => e2e.stop());

async function connect(user: Awaited<ReturnType<typeof e2e.newUser>>, scope?: string) {
  const registered = await e2e
    .http()
    .post('/api/v1/oauth/register')
    .send({ client_name: 'Claude', redirect_uris: [REDIRECT] })
    .expect(201);
  const clientId = registered.body.client_id as string;
  const approved = await e2e
    .post('/oauth/authorize', user, {
      clientId,
      redirectUri: REDIRECT,
      codeChallenge: CHALLENGE,
      codeChallengeMethod: 'S256',
      state: 's1',
      ...(scope ? { scope } : {}),
    })
    .expect(200);
  const code = new URL(approved.body.redirectTo).searchParams.get('code')!;
  const token = await e2e
    .http()
    .post('/api/v1/oauth/token')
    .type('form')
    .send({
      grant_type: 'authorization_code',
      code,
      code_verifier: VERIFIER,
      client_id: clientId,
      redirect_uri: REDIRECT,
    })
    .expect(200);
  return token.body as { access_token: string; refresh_token: string };
}

const mcp = (accessToken: string | null, method: string, params?: unknown) => {
  const req = e2e.http().post('/api/v1/mcp');
  if (accessToken) req.set('Authorization', `Bearer ${accessToken}`);
  return req.send({ jsonrpc: '2.0', id: 1, method, params });
};

describe('connecting Claude or ChatGPT', () => {
  it('publishes the sign-in metadata without login', async () => {
    const res = await e2e.http().get('/api/v1/oauth/metadata/authorization-server').expect(200);
    expect(res.body.code_challenge_methods_supported).toEqual(['S256']);
    await e2e.http().get('/api/v1/oauth/metadata/protected-resource').expect(200);
  });

  it('refuses the MCP address without a connector token, pointing at the metadata', async () => {
    const res = await mcp(null, 'tools/list').expect(401);
    expect(res.headers['www-authenticate']).toContain('resource_metadata=');
    const user = await e2e.newUser();
    await e2e
      .http()
      .post('/api/v1/mcp')
      .set('Authorization', `Bearer ${user.token}`)
      .send({})
      .expect(401);
  });

  it('lets a person connect, read their data, and disconnect', async () => {
    const user = await e2e.newUser();
    const { access_token } = await connect(user);

    const tools = await mcp(access_token, 'tools/list').expect(200);
    expect(tools.body.result.tools.length).toBeGreaterThan(0);

    const score = await mcp(access_token, 'tools/call', {
      name: 'get_summary',
      arguments: { month: '2026-11' },
    }).expect(200);
    expect(score.body.result.isError).toBe(false);

    const grants = await e2e.get('/oauth/grants', user).expect(200);
    expect(grants.body.grants).toHaveLength(1);
    expect(grants.body.mcpUrl).toMatch(/\/api\/v1\/mcp$/);
    expect(grants.body.grants[0].clientName).toBe('Claude');

    await e2e.delete(`/oauth/grants/${grants.body.grants[0].id}`, user).expect(204);
    await mcp(access_token, 'tools/list').expect(401);
  });

  it('shows one person only their own connections, and cannot disconnect another persons', async () => {
    const a = await e2e.newUser();
    const b = await e2e.newUser();
    await connect(a);
    expect((await e2e.get('/oauth/grants', b).expect(200)).body.grants).toHaveLength(0);
    const [grant] = (await e2e.get('/oauth/grants', a).expect(200)).body.grants;
    await e2e.delete(`/oauth/grants/${grant.id}`, b).expect(404);
  });

  it('ends every connection when the person logs out everywhere', async () => {
    const user = await e2e.newUser();
    const { access_token } = await connect(user);
    await e2e.post('/me/logout-all', user, {}).expect(204);
    await mcp(access_token, 'tools/list').expect(401);
  });

  it('refuses an unregistered redirect address', async () => {
    const user = await e2e.newUser();
    const registered = await e2e
      .http()
      .post('/api/v1/oauth/register')
      .send({ client_name: 'App', redirect_uris: [REDIRECT] })
      .expect(201);
    await e2e
      .post('/oauth/authorize', user, {
        clientId: registered.body.client_id,
        redirectUri: 'https://evil.example/cb',
        codeChallenge: CHALLENGE,
        codeChallengeMethod: 'S256',
      })
      .expect(400);
  });

  it('lets a full-access app add, delete and restore, and a read-only one do nothing', async () => {
    const user = await e2e.newUser();
    const { groups } = (await e2e.get('/categories', user).expect(200)).body as {
      groups: { categories: { id: string; name: string }[] }[];
    };
    const categoryId = groups[0]!.categories[0]!.id;
    const call = (token: string, name: string, args: unknown) =>
      mcp(token, 'tools/call', { name, arguments: args }).expect(200);

    const readOnly = await connect(user);
    const refused = await call(readOnly.access_token, 'add_expense', {
      categoryId,
      amountMinor: 1200,
      occurredOn: '2026-12-10',
    });
    expect(refused.body.result.isError).toBe(true);

    const full = await connect(user, 'full');
    const added = await call(full.access_token, 'add_expense', {
      categoryId,
      amountMinor: 1200,
      occurredOn: '2026-12-10',
      note: 'Coffee',
    });
    expect(added.body.result.isError).toBe(false);
    const expense = JSON.parse(added.body.result.content[0].text) as { id: string; note: string };
    expect(expense.note).toBe('Coffee · Added by Claude');

    const deleted = await call(full.access_token, 'delete_expense', { id: expense.id });
    expect(deleted.body.result.isError).toBe(false);

    const trash = await e2e.get('/oauth/trash', user).expect(200);
    expect(trash.body.items).toHaveLength(1);
    expect(trash.body.items[0].deletedBy).toBe('Claude');

    await e2e.post(`/oauth/trash/${trash.body.items[0].id}/restore`, user, {}).expect(201);
    expect((await e2e.get('/oauth/trash', user).expect(200)).body.items).toHaveLength(0);
    const list = await call(full.access_token, 'list_transactions', { month: '2026-12' });
    expect(list.body.result.content[0].text).toContain(expense.id);

    const other = await e2e.newUser();
    expect((await e2e.get('/oauth/trash', other).expect(200)).body.items).toHaveLength(0);
  });
});

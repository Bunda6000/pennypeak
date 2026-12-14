import type {
  BackupFile,
  BackupImportResponse,
  CategoriesResponse,
  TransactionsResponse,
} from '@pennypeak/shared';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type E2eUser, E2eHarness } from '../testing/e2e.js';

// Needs a migrated PostgreSQL database (CI provides one). Skipped when DATABASE_URL is unset.
describe.skipIf(!process.env.DATABASE_URL)('backup', () => {
  const e2e = new E2eHarness('@backup-test.example');
  beforeAll(() => e2e.start());
  afterAll(() => e2e.stop(), 60_000);

  /** Sends already-compressed bytes exactly as they are, the way a browser's fetch would. */
  async function sendRaw(path: string, token: string, bytes: Buffer) {
    const server = e2e.app.getHttpServer() as import('node:http').Server;
    if (!server.listening) await new Promise<void>((done) => server.listen(0, done));
    const { port } = server.address() as AddressInfo;
    return new Promise<{ status: number; text: string }>((resolve, reject) => {
      const req = httpRequest(
        {
          port,
          path,
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'Content-Encoding': 'gzip',
            'Content-Length': bytes.length,
          },
        },
        (res) => {
          let text = '';
          res.on('data', (chunk: Buffer) => (text += chunk.toString()));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
        },
      );
      req.on('error', reject);
      req.end(bytes);
    });
  }

  const today = () => new Date().toISOString().slice(0, 10);

  async function categoryId(user: E2eUser, name: string): Promise<string> {
    const { groups } = (await e2e.get('/categories', user).expect(200)).body as CategoriesResponse;
    const found = groups.flatMap((g) => g.categories).find((c) => c.name === name);
    if (!found) throw new Error(`No category ${name}`);
    return found.id;
  }

  async function spend(user: E2eUser, amountMinor: number, note: string) {
    await e2e
      .post('/transactions', user, {
        categoryId: await categoryId(user, 'Groceries'),
        amountMinor,
        occurredOn: today(),
        note,
      })
      .expect(201);
  }

  const expenses = async (user: E2eUser) =>
    ((await e2e.get('/transactions', user).expect(200)).body as TransactionsResponse).transactions;

  const exportOf = async (user: E2eUser) =>
    (await e2e.get('/backup', user).expect(200)).body as BackupFile;

  it('needs a login', async () => {
    expect((await e2e.http().get('/api/v1/backup')).status).toBe(401);
    expect((await e2e.http().post('/api/v1/backup').send({})).status).toBe(401);
  });

  it('exports only the caller’s own data', async () => {
    const alice = await e2e.newUser();
    const bob = await e2e.newUser();
    await spend(alice, 1_234, 'alice-secret');
    await spend(bob, 555, 'bob-note');

    const file = await exportOf(bob);
    const text = JSON.stringify(file);
    expect(text).toContain('bob-note');
    expect(text).not.toContain('alice-secret');
    expect(text).not.toContain(alice.id);
    for (const rows of Object.values(file.tables)) {
      for (const row of rows) expect(row.userId).toBe(bob.id);
    }
  });

  it('restores into an empty account while the original still exists, leaving the original alone', async () => {
    const alice = await e2e.newUser();
    await spend(alice, 4_200, 'rent-ish');
    const file = await exportOf(alice);

    const bob = await e2e.newUser();
    const restored = await e2e.post('/backup', bob, file).expect(201);
    expect((restored.body as BackupImportResponse).rows).toBeGreaterThan(0);

    const bobs = await expenses(bob);
    expect(bobs).toHaveLength(1);
    expect(bobs[0]).toMatchObject({ amountMinor: 4_200, note: 'rent-ish' });
    // The copy has its own ids, and its category belongs to bob.
    const alices = await expenses(alice);
    expect(alices).toHaveLength(1);
    expect(bobs[0]?.id).not.toBe(alices[0]?.id);
    expect(await exportOf(alice)).toMatchObject({
      tables: { transaction: [{ userId: alice.id }] },
    });

    // The same file can be restored again into another empty account.
    const carol = await e2e.newUser();
    await e2e.post('/backup', carol, file).expect(201);
    expect(await expenses(carol)).toHaveLength(1);
  });

  it('refuses an account that already has data', async () => {
    const alice = await e2e.newUser();
    await spend(alice, 100, 'one');
    const file = await exportOf(alice);

    const bob = await e2e.newUser();
    await spend(bob, 200, 'bobs');
    await e2e.post('/backup', bob, file).expect(409);
    expect(await expenses(bob)).toHaveLength(1);
    // Restoring into the same account twice is refused as well.
    await e2e.post('/backup', alice, file).expect(409);
    expect(await expenses(alice)).toHaveLength(1);
  });

  it('cannot be used to reach into another account', async () => {
    const alice = await e2e.newUser();
    await spend(alice, 777, 'alice-private');
    const aliceFile = await exportOf(alice);
    const aliceCategoryId = await categoryId(alice, 'Groceries');

    // A file built by hand that points at alice's category and claims alice as owner.
    const bob = await e2e.newUser();
    const crafted: BackupFile = {
      ...aliceFile,
      tables: {
        transaction: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            userId: alice.id,
            categoryId: aliceCategoryId,
            amountMinor: { $n: '999' },
            occurredOn: { $d: new Date().toISOString() },
            note: 'planted',
          },
        ],
      },
    };
    await e2e.post('/backup', bob, crafted).expect(400);

    // Nothing was planted in alice's account or made in bob's, and bob keeps his default categories.
    expect((await expenses(alice)).map((t) => t.note)).toEqual(['alice-private']);
    expect(await expenses(bob)).toHaveLength(0);
    expect(await categoryId(bob, 'Groceries')).not.toBe(aliceCategoryId);
  });

  it('rejects files that are not backups', async () => {
    const bob = await e2e.newUser();
    await e2e.post('/backup', bob, { format: 'other' }).expect(400);
    await e2e.post('/backup', bob, 'nonsense').expect(400);
  });

  describe('merge', () => {
    const merge = (user: E2eUser, file: unknown) => e2e.post('/backup?mode=merge', user, file);
    const notes = async (user: E2eUser) => (await expenses(user)).map((t) => t.note).sort();

    it('adds a backup to an account that has data, keeping what it already had', async () => {
      const alice = await e2e.newUser();
      await spend(alice, 100, 'from-alice');
      const file = await exportOf(alice);

      const bob = await e2e.newUser();
      await spend(bob, 200, 'bobs-own');
      const answer = (await merge(bob, file).expect(201)).body as BackupImportResponse;
      expect(answer.rows).toBeGreaterThan(0);
      expect(await notes(bob)).toEqual(['bobs-own', 'from-alice']);
      // The copy belongs to bob and has its own id, and alice is untouched.
      expect((await expenses(alice)).map((t) => t.note)).toEqual(['from-alice']);
      const ids = [...(await expenses(alice)), ...(await expenses(bob))].map((t) => t.id);
      expect(new Set(ids).size).toBe(3);
    });

    it('reuses the categories the account already has instead of making them twice', async () => {
      const alice = await e2e.newUser();
      await spend(alice, 100, 'one');
      const bob = await e2e.newUser();
      await merge(bob, await exportOf(alice)).expect(201);

      const { groups } = (await e2e.get('/categories', bob).expect(200)).body as CategoriesResponse;
      const groceries = groups.flatMap((g) => g.categories).filter((c) => c.name === 'Groceries');
      expect(groceries).toHaveLength(1);
      expect((await expenses(bob))[0]?.categoryId).toBe(groceries[0]?.id);
    });

    it('is safe to repeat: the same file twice adds nothing the second time', async () => {
      const alice = await e2e.newUser();
      await spend(alice, 100, 'one');
      await spend(alice, 100, 'one');
      await spend(alice, 250, 'two');
      const file = await exportOf(alice);

      const bob = await e2e.newUser();
      const first = (await merge(bob, file).expect(201)).body as BackupImportResponse;
      const second = (await merge(bob, file).expect(201)).body as BackupImportResponse;
      expect(first.rows).toBeGreaterThan(0);
      expect(second.rows).toBe(0);
      expect(second.skipped).toBeGreaterThan(0);
      // Two identical expenses stay two, not one and not four.
      expect(await notes(bob)).toEqual(['one', 'one', 'two']);
      // Merging a file into the account it came from changes nothing either.
      expect(((await merge(alice, file).expect(201)).body as BackupImportResponse).rows).toBe(0);
      expect(await expenses(alice)).toHaveLength(3);
    });

    it('adds only what is missing when the file overlaps the account', async () => {
      const alice = await e2e.newUser();
      await spend(alice, 100, 'shared');
      const bob = await e2e.newUser();
      await merge(bob, await exportOf(alice)).expect(201);
      await spend(alice, 300, 'only-alice');
      await spend(bob, 400, 'only-bob');

      await merge(bob, await exportOf(alice)).expect(201);
      expect(await notes(bob)).toEqual(['only-alice', 'only-bob', 'shared']);
    });

    it('does not combine different currencies', async () => {
      const alice = await e2e.newUser();
      await spend(alice, 100, 'one');
      const file = await exportOf(alice);
      const bob = await e2e.newUser();
      await spend(bob, 200, 'bobs');
      const other = { ...file, user: { ...file.user, baseCurrency: 'XTS' } };
      const refused = await merge(bob, other).expect(400);
      expect(JSON.stringify(refused.body)).toContain('cannot be combined');
      expect(await notes(bob)).toEqual(['bobs']);
    });

    it('cannot be used to reach into another account, and a bad row leaves the account as it was', async () => {
      const alice = await e2e.newUser();
      await spend(alice, 777, 'alice-private');
      const aliceCategory = await categoryId(alice, 'Groceries');
      const bob = await e2e.newUser();
      await spend(bob, 5, 'bobs');
      const file = await exportOf(bob);
      const crafted: BackupFile = {
        ...file,
        tables: {
          transaction: [
            ...(file.tables.transaction ?? []),
            {
              id: '00000000-0000-4000-8000-000000000002',
              userId: alice.id,
              categoryId: aliceCategory,
              amountMinor: { $n: '999' },
              occurredOn: { $d: new Date().toISOString() },
              note: 'planted',
            },
          ],
        },
      };
      await merge(bob, crafted).expect(400);
      expect((await expenses(alice)).map((t) => t.note)).toEqual(['alice-private']);
      expect(await notes(bob)).toEqual(['bobs']);
    });

    it('needs a login, and an unknown mode is refused', async () => {
      expect((await e2e.http().post('/api/v1/backup?mode=merge').send({})).status).toBe(401);
      const bob = await e2e.newUser();
      await e2e.post('/backup?mode=overwrite', bob, await exportOf(bob)).expect(400);
    });
  });

  describe('large and compressed files', () => {
    it('accepts a backup sent gzip-compressed that is bigger than an ordinary request may be', async () => {
      const alice = await e2e.newUser();
      await spend(alice, 100, 'seed');
      const file = await exportOf(alice);
      const template = (file.tables.transaction ?? [])[0]!;
      // Over 4 MB of JSON: too big for an ordinary request, small once compressed.
      const many = Array.from({ length: 9_000 }, (_, i) => ({
        ...template,
        id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        note: `row ${i} ${'x'.repeat(170)}`,
      }));
      const big: BackupFile = { ...file, tables: { ...file.tables, transaction: many } };
      const json = JSON.stringify(big);
      expect(json.length).toBeGreaterThan(4_300_000);
      const packed = gzipSync(json);
      expect(packed.length).toBeLessThan(1_000_000);

      const bob = await e2e.newUser();
      const response = await sendRaw('/api/v1/backup', bob.token, packed);
      expect(response.status).toBe(201);
      expect((JSON.parse(response.text) as BackupImportResponse).rows).toBeGreaterThan(9_000);
      expect(await e2e.prisma.transaction.count({ where: { userId: bob.id } })).toBe(9_000);
      // Writing 9,000 rows takes about 4 seconds on the CI machine, close to the 5 second default.
    }, 30_000);

    it('still refuses an ordinary request that is too big', async () => {
      const bob = await e2e.newUser();
      const huge = JSON.stringify({ filler: 'x'.repeat(4_500_000) });
      await e2e
        .http()
        .post('/api/v1/me/unknown')
        .set('Authorization', `Bearer ${bob.token}`)
        .set('Content-Type', 'application/json')
        .send(huge)
        .expect(413);
    });
  });
});

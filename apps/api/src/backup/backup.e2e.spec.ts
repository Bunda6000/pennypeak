import type {
  BackupFile,
  BackupImportResponse,
  CategoriesResponse,
  TransactionsResponse,
} from '@pennypeak/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type E2eUser, E2eHarness } from '../testing/e2e.js';

// Needs a migrated PostgreSQL database (CI provides one). Skipped when DATABASE_URL is unset.
describe.skipIf(!process.env.DATABASE_URL)('backup', () => {
  const e2e = new E2eHarness('@backup-test.example');
  beforeAll(() => e2e.start());
  afterAll(() => e2e.stop());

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
});

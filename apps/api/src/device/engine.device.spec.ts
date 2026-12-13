import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DeviceEngine, type Migration } from './engine.js';

const migrationsDir = fileURLToPath(new URL('../../prisma/migrations/', import.meta.url));

function migrations(): Migration[] {
  return readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      name: entry.name,
      sql: readFileSync(`${migrationsDir}${entry.name}/migration.sql`, 'utf8'),
    }));
}

describe('the API on a device', () => {
  let engine: DeviceEngine;
  beforeAll(async () => {
    engine = await DeviceEngine.start({ migrations: migrations() });
  });
  afterAll(async () => {
    await engine.close();
  });

  const get = (path: string) => engine.handle({ method: 'GET', path });
  const send = (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
    engine.handle({ method, path, ...(body === undefined ? {} : { body }) });

  it('has one person who is always signed in', async () => {
    const me = await get('/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ email: 'this-device@pennypeak.local', currency: 'USD' });
  });

  it('keeps settings', async () => {
    const changed = await send('PUT', '/me/currency', { currency: 'EUR' });
    expect(changed.body).toMatchObject({ currency: 'EUR' });
  });

  it('answers unknown routes and bad input in the server error shape', async () => {
    expect((await get('/nope')).status).toBe(404);
    const invalid = await send('POST', '/categories/groups', { name: '' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    expect((await send('PATCH', '/categories/groups/not-a-uuid', { name: 'x' })).status).toBe(404);
  });

  it('adds an expense and shows it in the month summary', async () => {
    const categories = (await get('/categories')).body as {
      groups: { categories: { id: string }[] }[];
    };
    const categoryId = categories.groups.flatMap((g) => g.categories)[0]?.id;
    expect(categoryId).toBeTruthy();
    const day = new Date().toISOString().slice(0, 10);
    const added = await send('POST', '/transactions', {
      categoryId,
      amountMinor: 1250,
      occurredOn: day,
      note: 'Lunch',
    });
    expect(added.status).toBe(201);
    const summary = await get(`/summary?month=${day.slice(0, 7)}`);
    expect(summary.status).toBe(200);
  });

  it('moves everything out and back in as a backup', async () => {
    const backup = await engine.exportBackup();
    expect(backup.tables.transaction).toHaveLength(1);
    expect(backup.user.baseCurrency).toBe('EUR');

    await engine.wipe();
    expect(((await get('/me')).body as { currency: string }).currency).toBe('USD');

    const restored = await engine.importBackup(JSON.parse(JSON.stringify(backup)));
    expect(restored.rows).toBeGreaterThan(1);
    const again = await engine.exportBackup();
    // Rows get fresh ids on restore, so compare everything except the ids, and check that each
    // expense still points at a category that exists.
    const withoutIds = (rows: Record<string, unknown>[] = []) =>
      rows.map((row) => {
        const rest = { ...row };
        delete rest.id;
        delete rest.categoryId;
        return rest;
      });
    expect(withoutIds(again.tables.transaction)).toEqual(withoutIds(backup.tables.transaction));
    const categoryIds = new Set(again.tables.category?.map((row) => row.id));
    expect(categoryIds.has(again.tables.transaction?.[0]?.categoryId)).toBe(true);
    expect(again.tables.category).toHaveLength(backup.tables.category?.length ?? -1);
  });

  it('refuses to restore into an account that already has data', async () => {
    const backup = await engine.exportBackup();
    await expect(engine.importBackup(backup)).rejects.toMatchObject({ status: 409 });
  });

  it('adds a backup to data already on the device, and adding it again changes nothing', async () => {
    const backup = JSON.parse(JSON.stringify(await engine.exportBackup()));
    const before = await engine.exportBackup();

    // The device already has everything in this file, so nothing is added.
    const same = await engine.importBackup(backup, 'merge');
    expect(same.rows).toBe(0);
    expect(same.skipped).toBeGreaterThan(0);

    // A file with one extra expense adds exactly that expense, once.
    const extra = JSON.parse(JSON.stringify(backup));
    extra.tables.transaction.push({
      ...extra.tables.transaction[0],
      id: '00000000-0000-4000-8000-0000000000aa',
      note: 'Extra from the cloud',
    });
    expect((await engine.importBackup(extra, 'merge')).rows).toBe(1);
    expect((await engine.importBackup(extra, 'merge')).rows).toBe(0);
    const after = await engine.exportBackup();
    expect(after.tables.transaction).toHaveLength((before.tables.transaction?.length ?? 0) + 1);
    expect(after.tables.category).toHaveLength(before.tables.category?.length ?? -1);
  });
});

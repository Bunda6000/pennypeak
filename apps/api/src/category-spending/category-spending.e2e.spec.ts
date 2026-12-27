import type { CategoryHistoryResponse, MonthSpendingResponse } from '@pennypeak/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PushSender } from '../push/push.sender.js';
import { LimitNotifier } from '../push/limit-notifier.js';
import { InMemoryPush } from '../testing/push-fakes.js';
import { E2eHarness, type E2eUser } from '../testing/e2e.js';
import { USERS_REPOSITORY } from '../users/users.repository.js';
import { CategorySpendingService } from './category-spending.service.js';

const e2e = new E2eHarness('@category-spending-test.example');
const now = new Date();
const today = now.toISOString().slice(0, 10);
/** "YYYY-MM-DD" in a month before the running one. */
const inMonth = (back: number, day: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, day))
    .toISOString()
    .slice(0, 10);

describe.skipIf(!process.env.DATABASE_URL)('spending by category', () => {
  beforeAll(() => e2e.start());
  afterAll(() => e2e.stop());

  const category = async (user: E2eUser, name: string) => {
    const { groups } = (await e2e.get('/categories', user).expect(200)).body as {
      groups: { categories: { id: string; name: string }[] }[];
    };
    return groups.flatMap((g) => g.categories).find((c) => c.name === name)!.id;
  };
  /** Written straight to the table: months of spending through the API would be slow. */
  const spend = (user: E2eUser, categoryId: string, day: string, units: number) =>
    e2e.prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId,
        kind: 'expense',
        amountMinor: units * 100,
        occurredOn: new Date(`${day}T00:00:00Z`),
      },
    });
  const month = async (user: E2eUser, query = '') =>
    (await e2e.get(`/spending${query}`, user).expect(200)).body as MonthSpendingResponse;
  /** Three whole months of groceries and restaurants. */
  const withHistory = async () => {
    const user = await e2e.newUser();
    const groceries = await category(user, 'Groceries');
    const restaurants = await category(user, 'Restaurants');
    for (const back of [1, 2, 3]) {
      for (const day of [2, 7, 12, 17, 22, 27]) {
        await spend(user, groceries, inMonth(back, day), 6_000);
      }
      await spend(user, restaurants, inMonth(back, 1), [0, 24_000, 18_000, 12_000][back]!);
    }
    return { user, groceries, restaurants };
  };

  it('needs a login, and hides other people', async () => {
    await e2e.http().get('/api/v1/spending').expect(401);
    const [a, b] = [await e2e.newUser(), await e2e.newUser()];
    const id = await category(a, 'Restaurants');
    await e2e.get(`/spending/${id}`, b).expect(404);
    await e2e.put(`/spending/${id}/limit`, b, { limitMinor: 100 }).expect(404);
  });

  it('starts with amounts only, and says when it can compare', async () => {
    const user = await e2e.newUser();
    await spend(user, await category(user, 'Groceries'), today, 900);
    const view = await month(user);
    expect(view).toMatchObject({ everydayMinor: 90_000, usualFrom: [] });
    expect(view.readyOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(view.categories[0]).toMatchObject({ state: null, usualByNowMinor: null });
  });

  it('compares with the three whole months before', async () => {
    const { user, restaurants } = await withHistory();
    await spend(user, restaurants, inMonth(0, 1), 30_000);
    const view = await month(user);
    expect(view.usualFrom).toHaveLength(3);
    const row = view.categories.find((c) => c.categoryId === restaurants)!;
    expect(row).toMatchObject({ usualMonthMinor: 1_800_000, usualByNowMinor: 1_800_000 });
    expect(row.state).toBe(view.day < 5 ? null : 'above');
    // A month that is over is compared whole.
    const last = await month(user, `?month=${inMonth(1, 1).slice(0, 7)}`);
    expect(last.day).toBe(last.daysInMonth);
  });

  it('keeps bills and what is not sorted out of the categories', async () => {
    const { user } = await withHistory();
    const electricity = await category(user, 'Electricity');
    await e2e
      .post('/obligations', user, {
        recurrence: 'monthly',
        name: 'EVN',
        payee: 'EVN',
        categoryId: electricity,
        expectedAmountMinor: 390_000,
        dueDay: 15,
        startMonth: today.slice(0, 7),
      })
      .expect(201);
    await spend(user, electricity, today, 3_900);
    const view = await month(user);
    expect(view.billsMinor).toBe(390_000);
    expect(view.categories.some((c) => c.categoryId === electricity)).toBe(false);
    await e2e.put(`/spending/${electricity}/limit`, user, { limitMinor: 100 }).expect(409);
  });

  it('suggests a limit, keeps it and takes it away', async () => {
    const { user, restaurants } = await withHistory();
    const page = (await e2e.get(`/spending/${restaurants}`, user).expect(200))
      .body as CategoryHistoryResponse;
    expect(page.months.map((m) => m.amountMinor)).toEqual([
      0, 0, 1_200_000, 1_800_000, 2_400_000, 0,
    ]);
    expect(page.suggestedLimitMinor).toBe(1_500_000);
    await e2e.put(`/spending/${restaurants}/limit`, user, { limitMinor: 0 }).expect(400);
    const set = (
      await e2e.put(`/spending/${restaurants}/limit`, user, { limitMinor: 1_500_000 }).expect(200)
    ).body as CategoryHistoryResponse;
    expect(set.category).toMatchObject({ limitMinor: 1_500_000, limitState: 'within' });
    expect(set.suggestedLimitMinor).toBeNull();
    const gone = (
      await e2e.put(`/spending/${restaurants}/limit`, user, { limitMinor: null }).expect(200)
    ).body as CategoryHistoryResponse;
    expect(gone.category.limitMinor).toBeNull();
  });

  it('warns once a month, but not about a limit that was passed when it was set', async () => {
    const { user, restaurants } = await withHistory();
    await e2e.put(`/spending/${restaurants}/limit`, user, { limitMinor: 1_500_000 }).expect(200);
    await spend(user, restaurants, inMonth(0, 1), 16_000);
    const push = new InMemoryPush();
    await push.save(user.id, {
      endpoint: 'https://push.example/mk',
      p256dh: 'p',
      auth: 'a',
      language: 'mk',
      timeZone: 'UTC',
    });
    const send = vi.fn().mockResolvedValue('sent');
    const notifier = new LimitNotifier(
      push,
      { send, publicKey: () => 'key' } as unknown as PushSender,
      e2e.app.get(USERS_REPOSITORY, { strict: false }),
      e2e.app.get(CategorySpendingService, { strict: false }),
      e2e.prisma,
      { now: () => new Date() },
    );
    expect(await notifier.send()).toMatchObject({ sent: 1 });
    expect(send.mock.calls[0]![1]).toMatchObject({
      title: expect.stringContaining('Ресторани'),
      url: `/spending/${restaurants}`,
    });
    expect(await notifier.send()).toMatchObject({ sent: 0, skipped: 1 });
    await e2e.put(`/spending/${restaurants}/limit`, user, { limitMinor: 1_400_000 }).expect(200);
    expect(await notifier.send()).toMatchObject({ sent: 0 });
    await e2e.put(`/spending/${restaurants}/limit`, user, { limitMinor: 1_700_000 }).expect(200);
    await spend(user, restaurants, inMonth(0, 1), 2_000);
    expect(await notifier.send()).toMatchObject({ sent: 1 });
  });
});

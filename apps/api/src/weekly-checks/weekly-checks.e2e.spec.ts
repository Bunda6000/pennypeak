import type {
  SaveWeeklyCheckResponse,
  TransactionResponse,
  WeeklyCheckResponse,
} from '@pennypeak/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { E2eHarness, type E2eUser } from '../testing/e2e.js';

const e2e = new E2eHarness('@weekly-check-test.example');
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);

describe.skipIf(!process.env.DATABASE_URL)('weekly balance check', () => {
  beforeAll(() => e2e.start());
  afterAll(() => e2e.stop());

  const send = async (user: E2eUser, body: object) =>
    (await e2e.put('/weekly-check', user, body).expect(200)).body as SaveWeeklyCheckResponse;
  const saved = async (user: E2eUser, body: object) => {
    const answer = await send(user, body);
    if (answer.status !== 'saved') throw new Error(`asked: ${JSON.stringify(answer.question)}`);
    return answer.check;
  };
  const asked = async (user: E2eUser, body: object) => {
    const answer = await send(user, body);
    if (answer.status !== 'ask') throw new Error('nothing was asked');
    return answer.question;
  };
  /** Checked `ago` days ago with this balance. */
  const started = async (balanceMinor: number, ago = 7) => {
    const user = await e2e.newUser();
    await saved(user, { balanceMinor });
    await e2e.prisma.weeklyCheck.updateMany({
      where: { userId: user.id },
      data: {
        day: new Date(`${daysAgo(ago)}T00:00:00Z`),
        takenAt: new Date(Date.now() - ago * DAY),
      },
    });
    return user;
  };
  const category = async (user: E2eUser, name: string) => {
    const { groups } = (await e2e.get('/categories', user).expect(200)).body as {
      groups: { categories: { id: string; name: string }[] }[];
    };
    return groups.flatMap((g) => g.categories).find((c) => c.name === name)!.id;
  };
  const spend = async (user: E2eUser, amountMinor: number, occurredOn = daysAgo(2)) =>
    (
      await e2e
        .post('/transactions', user, {
          categoryId: await category(user, 'Groceries'),
          amountMinor,
          occurredOn,
        })
        .expect(201)
    ).body as TransactionResponse;
  const weekly = async (user: E2eUser) =>
    (
      (await e2e.get('/transactions?limit=50', user).expect(200)).body
        .transactions as TransactionResponse[]
    ).filter((t) => t.kind === 'weekly');
  const unsorted = async (user: E2eUser) =>
    (await weekly(user)).reduce((sum, t) => sum + t.amountMinor, 0);
  const salary = (user: E2eUser, amountMinor: number, day: string) =>
    e2e
      .post('/income', user, {
        recurrence: 'one_off',
        name: 'Salary',
        amountMinor,
        receivedOn: day,
      })
      .expect(201);

  it('needs a login', async () => {
    await e2e.http().get('/api/v1/weekly-check').expect(401);
    await e2e.http().put('/api/v1/weekly-check').send({ balanceMinor: 1 }).expect(401);
  });

  it('only starts the count the first time, also as the very first thing', async () => {
    const user = await e2e.newUser();
    expect((await e2e.get('/weekly-check', user).expect(200)).body).toMatchObject({
      active: false,
      due: false,
      last: null,
    });
    const check = await saved(user, { balanceMinor: 100_000 });
    expect(check).toMatchObject({ active: true, due: false, result: null });
    expect(await weekly(user)).toEqual([]);
  });

  it('works out the week, and a later receipt takes its part out', async () => {
    const user = await started(150_000);
    await spend(user, 3_000);
    const check = await saved(user, { balanceMinor: 121_300 });
    expect(check.result).toMatchObject({ spentMinor: 28_700, unsortedMinor: 25_700 });
    expect(await unsorted(user)).toBe(25_700);
    expect((await weekly(user))[0]!.categoryName).toBe('Not sorted yet');

    const late = await spend(user, 5_000);
    expect(await unsorted(user)).toBe(20_700);
    await e2e.patch(`/transactions/${late.id}`, user, { amountMinor: 6_000 }).expect(200);
    expect(await unsorted(user)).toBe(19_700);
    await e2e
      .delete(`/transactions/${late.id}`, user)
      .expect((r) => expect(r.status).toBeLessThan(300));
    expect(await unsorted(user)).toBe(25_700);
    const status = (await e2e.get('/weekly-check', user).expect(200)).body as WeeklyCheckResponse;
    expect(status.result!.spentMinor).toBe(28_700);
  });

  it('takes a bill out when it is marked as paid, also afterwards', async () => {
    const user = await started(150_000);
    const month = daysAgo(0).slice(0, 7);
    await e2e
      .post('/obligations', user, {
        recurrence: 'monthly',
        name: 'EVN',
        payee: 'EVN',
        categoryId: await category(user, 'Electricity'),
        expectedAmountMinor: 3_900,
        dueDay: 15,
        startMonth: month,
      })
      .expect(201);
    await e2e.post(`/bills/generate?month=${month}`, user, {}).expect(200);
    const { id } = (await e2e.prisma.bill.findFirst({ where: { userId: user.id } }))!;
    await saved(user, { balanceMinor: 121_300 });
    expect(await unsorted(user)).toBe(28_700);
    await e2e.post(`/bills/${id}/pay`, user, { paidOn: daysAgo(1) }).expect(200);
    expect(await unsorted(user)).toBe(24_800);
    const { result } = (await e2e.get('/weekly-check', user).expect(200))
      .body as WeeklyCheckResponse;
    expect(result).toMatchObject({
      spentMinor: 24_800,
      bills: [{ name: 'EVN', amountMinor: 3_900 }],
    });
  });

  it('asks where more money than expected came from, and saves nothing until then', async () => {
    const user = await started(100_000);
    const question = await asked(user, { balanceMinor: 140_000 });
    expect(question).toEqual({ kind: 'more', excessMinor: 40_000, bills: [], early: null });
    expect(await e2e.prisma.weeklyCheck.count({ where: { userId: user.id } })).toBe(1);

    const check = await saved(user, {
      balanceMinor: 140_000,
      reason: { kind: 'money', amountMinor: 50_000 },
    });
    expect(check.result).toMatchObject({ otherMinor: 50_000, spentMinor: 10_000 });
  });

  it('leaves a week unknown instead of guessing, and goes on from the new balance', async () => {
    const user = await started(100_000);
    const check = await saved(user, { balanceMinor: 140_000, reason: { kind: 'unknown' } });
    expect(check.result!.spentMinor).toBeNull();
    expect(check.last!.balanceMinor).toBe(140_000);
    expect(await weekly(user)).toEqual([]);
  });

  it('does not take a late salary for spending, now or next week', async () => {
    const user = await started(50_000);
    await salary(user, 180_000, daysAgo(4));
    expect(await asked(user, { balanceMinor: 40_000 })).toEqual({
      kind: 'salary',
      name: 'Salary',
      amountMinor: 180_000,
    });
    const check = await saved(user, { balanceMinor: 40_000, salaryArrived: false });
    expect(check.result).toMatchObject({ spentMinor: 10_000, carryMinor: 180_000 });

    await e2e.prisma.weeklyCheck.updateMany({
      where: { userId: user.id, outMinor: { not: null } },
      data: { day: new Date(`${daysAgo(3)}T00:00:00Z`), takenAt: new Date(Date.now() - 3 * DAY) },
    });
    const next = await saved(user, { balanceMinor: 200_000 });
    expect(next.result!.spentMinor).toBe(20_000);
  });

  it('asks once whether goal money left the account', async () => {
    const user = await started(100_000);
    const goal = (
      await e2e
        .post('/goals', user, { kind: 'monthly', name: 'Sea', monthlyMinor: 15_000, priority: 1 })
        .expect(201)
    ).body as { id: string };
    await e2e
      .post(`/goals/${goal.id}/contributions`, user, {
        amountMinor: 15_000,
        occurredOn: daysAgo(1),
      })
      .expect(201);
    expect(await asked(user, { balanceMinor: 80_000 })).toEqual({
      kind: 'goals',
      amountMinor: 15_000,
    });
    const check = await saved(user, { balanceMinor: 80_000, goalsInAccount: false });
    expect(check.result).toMatchObject({ goalsMinor: 15_000, spentMinor: 5_000 });
    const again = await saved(user, { balanceMinor: 79_000, change: true });
    expect(again.result!.spentMinor).toBe(6_000);
  });

  it('keeps a hand correction, and forgets a week whose expense is deleted', async () => {
    const user = await started(100_000, 3);
    await saved(user, { balanceMinor: 90_000 });
    const row = (await weekly(user))[0]!;
    await e2e
      .patch(`/transactions/${row.id}`, user, { amountMinor: row.amountMinor - 500 })
      .expect(200);
    expect(await unsorted(user)).toBe(9_500);
    const { result } = (await e2e.get('/weekly-check', user).expect(200))
      .body as WeeklyCheckResponse;
    expect(result).toMatchObject({ spentMinor: 9_500, correctionMinor: -500 });
    await e2e
      .delete(`/transactions/${row.id}`, user)
      .expect((r) => expect(r.status).toBeLessThan(300));
    expect(await weekly(user)).toEqual([]);
    const after = (await e2e.get('/weekly-check', user).expect(200)).body as WeeklyCheckResponse;
    expect(after.result!.spentMinor).toBeNull();
  });

  it('never shows one person the check of another', async () => {
    const [mine, other] = [await started(100_000), await e2e.newUser()];
    await saved(mine, { balanceMinor: 90_000 });
    const { body } = await e2e.get('/weekly-check', other).expect(200);
    expect(body).toMatchObject({ active: false, last: null, result: null });
  });

  it('starts over after four weeks', async () => {
    const user = await started(100_000, 40);
    expect((await saved(user, { balanceMinor: 10_000 })).result).toBeNull();
    expect(await weekly(user)).toEqual([]);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { BillsService } from '../bills/bills.service.js';
import { DEFAULT_CATEGORY_GROUPS } from '../categories/categories.seed.js';
import { GoalsService } from '../goals/goals.service.js';
import { ObligationsService } from '../obligations/obligations.service.js';
import { InMemoryBills } from '../testing/bills-fake.js';
import { FakeClock, InMemoryCategories } from '../testing/fakes.js';
import { InMemoryGoals } from '../testing/goals-fake.js';
import { InMemoryIncome } from '../testing/income-fake.js';
import { InMemoryObligations } from '../testing/obligations-fake.js';
import { InMemoryTransactions } from '../testing/transactions-fake.js';
import { LeftToSpendService } from './left-to-spend.service.js';

const A = 'user-a';
const B = 'user-b';
const MONTH = '2026-11';

let categories: InMemoryCategories;
let obligations: ObligationsService;
let transactions: InMemoryTransactions;
let income: InMemoryIncome;
let bills: BillsService;
let goals: GoalsService;
let service: LeftToSpendService;

beforeEach(async () => {
  categories = new InMemoryCategories();
  await categories.seedDefaultsOnce(A, DEFAULT_CATEGORY_GROUPS);
  const clock = new FakeClock(); // 2026-11-08
  const nameOf = (userId: string, id: string) =>
    categories.categories.find((c) => c.userId === userId && c.id === id)!.name;
  const stored = new InMemoryObligations(nameOf, () => MONTH);
  transactions = new InMemoryTransactions(nameOf);
  income = new InMemoryIncome();
  obligations = new ObligationsService(stored, categories);
  const repository = new InMemoryBills(stored, transactions);
  bills = new BillsService(repository, stored, clock);
  goals = new GoalsService(new InMemoryGoals(), clock);
  service = new LeftToSpendService(income, transactions, repository, bills, goals, clock);
});

const category = (name: string) =>
  categories.categories.find((c) => c.userId === A && c.name === name)!.id;

async function setUp() {
  await income.create(A, {
    name: 'Salary',
    amountMinor: 240_000,
    recurrence: 'monthly',
    receivedOn: null,
    startMonth: '2026-01',
    endMonth: null,
    payDay: 1,
  });
  await transactions.create(A, {
    kind: 'expense',
    categoryId: category('Groceries'),
    amountMinor: 60_000,
    occurredOn: '2026-11-03',
    note: null,
  });
  await obligations.create(A, {
    recurrence: 'monthly',
    name: 'Rent',
    payee: null,
    categoryId: category('Mortgage'),
    expectedAmountMinor: 65_000,
    dueDay: 5,
    startMonth: MONTH,
  } as never);
  return goals.create(A, {
    kind: 'target',
    name: 'Trip',
    priority: 2,
    targetMinor: 180_000,
    monthlyMinor: 20_000,
  } as never);
}

describe('left to spend', () => {
  it('counts this month’s bills even before the Bills screen was ever opened', async () => {
    await setUp();
    expect(await service.month(A, MONTH)).toMatchObject({
      incomeMinor: 240_000,
      everydayMinor: 60_000,
      billsPaidMinor: 0,
      billsToPayMinor: 65_000,
      goalsMinor: 20_000,
      leftMinor: 95_000,
    });
  });

  it('stays the same when the planned bill is paid or the goal gets its money', async () => {
    const goal = await setUp();
    await service.month(A, MONTH);
    const [rent] = (await bills.list(A, MONTH)).bills;
    await bills.pay(A, rent!.id, {});
    expect(await service.month(A, MONTH)).toMatchObject({
      everydayMinor: 60_000,
      billsPaidMinor: 65_000,
      billsToPayMinor: 0,
      leftMinor: 95_000,
    });
    await goals.addContribution(A, goal.id, {
      amountMinor: 20_000,
      occurredOn: '2026-11-08',
    } as never);
    expect((await service.month(A, MONTH)).leftMinor).toBe(95_000);
  });

  it('only sees the user’s own money', async () => {
    await setUp();
    expect(await service.month(B, MONTH)).toMatchObject({ incomeMinor: 0, leftMinor: 0 });
  });
});

describe('how well the spending is known', () => {
  const spend = (occurredOn: string, kind: 'expense' | 'estimate' = 'expense') =>
    transactions.create(A, {
      kind,
      categoryId: category('Groceries'),
      amountMinor: 1_000,
      occurredOn,
      note: null,
    });

  it('is unknown when nothing was added since the start of the month', async () => {
    expect((await service.month(A, MONTH)).spending).toEqual({
      known: 'unknown',
      entryDays: 0,
      neededDays: 5,
      quietDays: null,
    });
  });

  it('is exact from the first week on, and about with a rough number', async () => {
    await spend('2026-11-03');
    expect((await service.month(A, MONTH)).spending).toMatchObject({
      known: 'exact',
      quietDays: 5,
    });
    await spend('2026-11-08', 'estimate');
    expect((await service.month(A, MONTH)).spending).toMatchObject({
      known: 'about',
      quietDays: 0,
    });
  });

  it("follows the device's own day", async () => {
    await spend('2026-11-07');
    const next = await service.month(A, MONTH, '2026-11-09');
    expect(next.spending.quietDays).toBe(2);
  });
});

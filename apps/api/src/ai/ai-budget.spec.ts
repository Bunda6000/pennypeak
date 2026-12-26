import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { FakeClock } from '../testing/fakes.js';
import { AiBudget, monthlyCapUsd } from './ai-budget.js';

function setup(cap: number) {
  const rows = new Map<string, bigint>();
  const aiSpend = {
    findUnique: async ({ where }: { where: { month: string } }) =>
      rows.has(where.month) ? { microUsd: rows.get(where.month) } : null,
    upsert: async (q: { where: { month: string }; create: { microUsd: number } }) => {
      rows.set(q.where.month, (rows.get(q.where.month) ?? 0n) + BigInt(q.create.microUsd));
    },
  };
  const budget = new AiBudget({ aiSpend } as unknown as PrismaService, new FakeClock(), cap);
  return { budget, rows };
}

describe('AiBudget', () => {
  it('adds up the month and stops at the cap', async () => {
    const { budget, rows } = setup(0.001);
    await budget.check();
    await budget.add(3_000, 200);
    expect(rows.get('2026-11')).toBe(400n);
    await budget.check();
    await budget.add(6_000, 0);
    await expect(budget.check()).rejects.toThrow('cap');
  });

  it('is $10 unless the setting is a number', () => {
    expect(monthlyCapUsd({})).toBe(10);
    expect(monthlyCapUsd({ AI_MONTHLY_CAP_USD: '25' })).toBe(25);
    expect(monthlyCapUsd({ AI_MONTHLY_CAP_USD: '0' })).toBe(0);
    expect(monthlyCapUsd({ AI_MONTHLY_CAP_USD: 'lots' })).toBe(10);
  });
});

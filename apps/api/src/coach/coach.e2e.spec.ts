import type { CoachAnswerResponse, CoachNoteEnvelope } from '@pennypeak/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { E2eHarness } from '../testing/e2e.js';

// Needs a migrated PostgreSQL database (CI provides one). Skipped when DATABASE_URL is unset.
describe.skipIf(!process.env.DATABASE_URL)('coach', () => {
  const e2e = new E2eHarness('@coach-test.example');
  beforeAll(() => e2e.start());
  afterAll(() => e2e.stop());

  it('needs a login', async () => {
    await e2e.http().post('/api/v1/coach/ask').send({ question: 'hi' }).expect(401);
  });

  it('rejects an empty question', async () => {
    const user = await e2e.newUser();
    await e2e.post('/coach/ask', user, { question: ' ' }).expect(400);
  });

  it('says honestly when there is no data yet', async () => {
    const user = await e2e.newUser();
    const body = (await e2e.post('/coach/ask', user, { question: 'How can I save?' }).expect(200))
      .body as CoachAnswerResponse;
    expect(body.provider).toBe('rules');
    expect(body.answer).toContain('no savings ideas yet');
    expect(body.facts).toEqual([]);
  });

  it('answers a goals question without goals', async () => {
    const user = await e2e.newUser();
    const body = (
      await e2e.post('/coach/ask', user, { question: 'Will I reach my goal?' }).expect(200)
    ).body as CoachAnswerResponse;
    expect(body.answer).toContain('no savings goals');
  });

  describe('note', () => {
    it('needs a login', async () => {
      await e2e.http().get('/api/v1/coach/note').expect(401);
    });

    it('has nothing to say without a plan for the month', async () => {
      const user = await e2e.newUser();
      const body = (await e2e.get('/coach/note', user).expect(200)).body as CoachNoteEnvelope;
      expect(body).toMatchObject({ note: null, waiting: null, category: null, calm: null });
    });

    it('names the category that is too high, and moves on once its limit is passed', async () => {
      const user = await e2e.newUser();
      const { groups } = (await e2e.get('/categories', user).expect(200)).body as {
        groups: { categories: { id: string; name: string }[] }[];
      };
      const id = (name: string) =>
        groups.flatMap((g) => g.categories).find((c) => c.name === name)!.id;
      const now = new Date();
      const at = (back: number, day: number) =>
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, day));
      const spend = (name: string, back: number, day: number, units: number) => ({
        userId: user.id,
        categoryId: id(name),
        kind: 'expense' as const,
        amountMinor: units * 100,
        occurredOn: at(back, day),
      });
      await e2e.prisma.transaction.createMany({
        data: [
          ...[1, 2, 3].flatMap((back) =>
            [1, 6, 11, 16, 21, 26].flatMap((day) => [
              spend('Groceries', back, day, 5_000),
              spend('Restaurants', back, day, 2_000),
            ]),
          ),
          spend('Groceries', 0, 1, 90_000),
          spend('Restaurants', 0, 1, 30_000),
        ],
      });
      const note = async () =>
        (await e2e.get('/coach/note', user).expect(200)).body as CoachNoteEnvelope;
      if (now.getUTCDate() < 5) return expect((await note()).category).toBeNull();
      expect((await note()).category!.category.categoryName).toBe('Groceries');
      await e2e
        .put(`/spending/${id('Groceries')}/limit`, user, { limitMinor: 2_000_000 })
        .expect(200);
      expect((await note()).category!.category.categoryName).toBe('Restaurants');
      await e2e
        .put(`/spending/${id('Restaurants')}/limit`, user, { limitMinor: 1_000_000 })
        .expect(200);
      expect((await note()).category!.category.limitState).toBe('over');
    });

    it('accepts the device day, and ignores one that is wrong', async () => {
      const user = await e2e.newUser();
      const today = new Date().toISOString().slice(0, 10);
      for (const value of [today, '1999-01-01', '2026-02-31', 'tomorrow', '']) {
        await e2e.get(`/coach/note?today=${value}`, user).expect(200);
      }
    });
  });
});

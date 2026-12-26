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
      expect(body).toEqual({ note: null, waiting: null });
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

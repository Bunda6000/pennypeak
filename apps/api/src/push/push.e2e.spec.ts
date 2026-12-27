import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { E2eHarness } from '../testing/e2e.js';

const SECRET = 'e2e-cron-secret-0123456789';

// Needs a migrated PostgreSQL database (CI provides one). Skipped when DATABASE_URL is unset.
describe.skipIf(!process.env.DATABASE_URL)('push', () => {
  const e2e = new E2eHarness('@push-test.example');

  beforeAll(async () => {
    process.env.CRON_SECRET = SECRET;
    delete process.env.VAPID_PUBLIC_KEY;
    await e2e.start();
  });
  afterAll(async () => {
    delete process.env.CRON_SECRET;
    await e2e.stop();
  });

  const subscription = (endpoint: string) => ({
    endpoint,
    keys: { p256dh: 'BPublicKey', auth: 'authSecret' },
    language: 'mk',
  });

  it('needs a login', async () => {
    await e2e.http().get('/api/v1/push/config').expect(401);
  });

  it('has no key without VAPID settings, and tracks the person devices', async () => {
    const user = await e2e.newUser();
    expect((await e2e.get('/push/config', user).expect(200)).body).toEqual({
      publicKey: null,
      subscribed: false,
      kinds: { newBills: true, dueSoon: true, coachNotes: true, weekly: true, limits: true },
    });
    await e2e.post('/push/subscriptions', user, subscription('https://push.example/a')).expect(204);
    expect(
      ((await e2e.get('/push/config', user).expect(200)).body as { subscribed: boolean })
        .subscribed,
    ).toBe(true);
    const other = await e2e.newUser();
    expect(
      ((await e2e.get('/push/config', other).expect(200)).body as { subscribed: boolean })
        .subscribed,
    ).toBe(false);
    await e2e
      .delete('/push/subscriptions', user, { endpoint: 'https://push.example/a' })
      .expect(204);
    expect(
      ((await e2e.get('/push/config', user).expect(200)).body as { subscribed: boolean })
        .subscribed,
    ).toBe(false);
  });

  it('takes a time zone and rejects an unknown one', async () => {
    const user = await e2e.newUser();
    await e2e
      .post('/push/subscriptions', user, {
        ...subscription('https://push.example/tz'),
        timeZone: 'Europe/Skopje',
      })
      .expect(204);
    await e2e
      .post('/push/subscriptions', user, {
        ...subscription('https://push.example/tz2'),
        timeZone: 'Not/AZone',
      })
      .expect(400);
  });

  it('rejects an insecure address and a missing key', async () => {
    const user = await e2e.newUser();
    await e2e
      .post('/push/subscriptions', user, { ...subscription('http://push.example/a') })
      .expect(400);
    await e2e
      .post('/push/subscriptions', user, { endpoint: 'https://push.example/a', keys: {} })
      .expect(400);
  });

  it('is deleted with the account', async () => {
    const user = await e2e.newUser();
    await e2e.post('/push/subscriptions', user, subscription('https://push.example/z')).expect(204);
    await e2e.delete('/me', user, { password: 'correct-horse-battery' }).expect(204);
  });

  it('keeps the daily job closed without the secret and runs with it', async () => {
    await e2e.http().get('/api/v1/jobs/coach-notes').expect(401);
    const body = (
      await e2e
        .http()
        .get('/api/v1/jobs/coach-notes')
        .set('Authorization', `Bearer ${SECRET}`)
        .expect(200)
    ).body as { sent: number };
    expect(typeof body.sent).toBe('number');
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Clock } from '../common/clock.js';
import { InMemoryPush } from '../testing/push-fakes.js';
import type { WeeklyChecksService } from '../weekly-checks/weekly-checks.service.js';
import type { PushSender } from './push.sender.js';
import { WeeklyNotifier } from './weekly-notifier.js';

const SUNDAY = new Date('2027-01-10T07:00:00Z');

function setup(now = SUNDAY, due = true) {
  const repository = new InMemoryPush();
  const send = vi.fn().mockResolvedValue('sent');
  const status = vi.fn().mockResolvedValue({ due });
  const notifier = new WeeklyNotifier(
    repository,
    { send, publicKey: () => 'key' } as unknown as PushSender,
    { status } as unknown as WeeklyChecksService,
    { now: () => now } as Clock,
  );
  return { repository, send, status, notifier };
}
const device = (language: string, timeZone = 'Europe/Skopje') => ({
  endpoint: `https://push.example/${language}`,
  p256dh: 'p',
  auth: 'a',
  language,
  timeZone,
});

describe('WeeklyNotifier', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it('asks on Sunday in the language of the phone, and opens the question', async () => {
    await t.repository.save('a', device('mk'));
    expect(await t.notifier.send()).toMatchObject({ sent: 1, skipped: 0 });
    expect(t.send.mock.calls[0]![1]).toMatchObject({
      title: 'Колку имате на сметката?',
      url: '/?check=1',
    });
    expect(t.status).toHaveBeenCalledWith('a', '2027-01-10');
  });

  it('stays quiet on other days, when nothing is due, and when it is switched off', async () => {
    const monday = setup(new Date('2027-01-11T07:00:00Z'));
    await monday.repository.save('a', device('en'));
    expect(await monday.notifier.send()).toMatchObject({ sent: 0, skipped: 1 });
    const early = setup(SUNDAY, false);
    await early.repository.save('a', device('en'));
    expect(await early.notifier.send()).toMatchObject({ sent: 0, skipped: 1 });
    await t.repository.save('a', device('en'));
    await t.repository.setKinds('a', {
      newBills: true,
      dueSoon: true,
      coachNotes: true,
      weekly: false,
    });
    expect(await t.notifier.send()).toMatchObject({ sent: 0, skipped: 1 });
  });

  it('goes on when one device fails', async () => {
    await t.repository.save('a', device('en'));
    await t.repository.save('b', device('de'));
    t.send.mockRejectedValueOnce(new Error('down'));
    expect(await t.notifier.send()).toMatchObject({ sent: 1, failed: 1 });
  });
});

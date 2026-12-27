import type { CoachNoteResponse } from '@pennypeak/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoachService } from '../coach/coach.service.js';
import { FakePushSender, InMemoryPush } from '../testing/push-fakes.js';
import type { UsersRepository } from '../users/users.repository.js';
import type { Clock } from '../common/clock.js';
import { noteMessage } from './push-text.js';
import { localDay, PushService } from './push.service.js';

const under: CoachNoteResponse = {
  month: '2026-12',
  status: 'under',
  plannedMinor: 150_000,
  spentMinor: 40_000,
  expectedMinor: 58_065,
  gapMinor: 18_065,
  monthSharePercent: 39,
  projectedMinor: 103_333,
  projectedLeftMinor: 46_667,
  daysElapsed: 12,
  goal: {
    goalId: 'g1',
    name: 'Emergency fund',
    savedMinor: 315_000,
    targetMinor: 750_000,
    remainingMinor: 435_000,
    paceMinor: 40_000,
    amountMinor: 46_600,
    restMinor: 388_400,
    completionBefore: '2027-10',
    completionAfter: '2027-05',
    monthsBefore: 10.9,
    monthsAfter: 5,
    monthsSooner: 5,
  },
};

const sub = (endpoint: string, language = 'en') => ({
  endpoint,
  keys: { p256dh: 'p', auth: 'a' },
  language: language as 'en',
  timeZone: 'UTC',
});

describe('noteMessage', () => {
  it('leads with the goal, in the device language and currency', () => {
    expect(noteMessage(under, 'USD', 'en')).toEqual({
      title: 'PennyPeak coach',
      body: '$466 could bring your Emergency fund 5 months closer.',
      url: '/coach',
    });
    expect(noteMessage(under, 'EUR', 'de')!.body).toContain('Monate näher');
  });

  it('falls back to the pace, and stays quiet when on track', () => {
    expect(noteMessage({ ...under, goal: null }, 'USD', 'en')!.body).toBe(
      'You are $180.65 under your spending pace.',
    );
    expect(
      noteMessage({ ...under, status: 'over', gapMinor: -5_000, goal: null }, 'USD', 'en')!.body,
    ).toBe('You are $50 over your spending pace.');
    expect(noteMessage({ ...under, status: 'on_track', goal: null }, 'USD', 'en')).toBeNull();
  });
});

describe('PushService', () => {
  let repo: InMemoryPush;
  let sender: FakePushSender;
  let note: ReturnType<typeof vi.fn>;
  let service: PushService;

  beforeEach(() => {
    repo = new InMemoryPush();
    sender = new FakePushSender();
    note = vi.fn(async () => ({ note: under, waiting: null, category: null, calm: null }));
    const users = {
      findById: async (id: string) => ({ id, baseCurrency: 'USD' }),
    } as unknown as UsersRepository;
    const clock = { now: () => new Date('2026-12-12T15:00:00Z') } as Clock;
    service = new PushService(repo, sender, users, { note } as unknown as CoachService, clock);
  });

  it('reports the key and whether this person has a device', async () => {
    expect(await service.config('u1')).toEqual({
      publicKey: 'test-public-key',
      subscribed: false,
      kinds: { newBills: true, dueSoon: true, coachNotes: true, weekly: true, limits: true },
    });
    await service.subscribe('u1', sub('https://push.example/1'));
    expect((await service.config('u1')).subscribed).toBe(true);
    expect((await service.config('u2')).subscribed).toBe(false);
  });

  it('moves a device to the new account and only removes your own', async () => {
    await service.subscribe('u1', sub('https://push.example/1'));
    await service.subscribe('u2', sub('https://push.example/1'));
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0]!.userId).toBe('u2');
    await service.unsubscribe('u1', 'https://push.example/1');
    expect(repo.rows).toHaveLength(1);
    await service.unsubscribe('u2', 'https://push.example/1');
    expect(repo.rows).toHaveLength(0);
  });

  it('sends a test to the own devices and forgets gone ones', async () => {
    await service.subscribe('u1', sub('https://push.example/1'));
    await service.subscribe('u1', sub('https://push.example/2'));
    await service.subscribe('u2', sub('https://push.example/3'));
    sender.outcomes.set('https://push.example/2', 'gone');
    expect(await service.test('u1')).toBe(1);
    expect(sender.sent.map((s) => s.endpoint)).toEqual([
      'https://push.example/1',
      'https://push.example/2',
    ]);
    expect(repo.rows.map((r) => r.endpoint)).toEqual([
      'https://push.example/1',
      'https://push.example/3',
    ]);
  });

  it('sends the daily note once per device, in its language', async () => {
    await service.subscribe('u1', sub('https://push.example/1', 'en'));
    await service.subscribe('u1', sub('https://push.example/2', 'fr'));
    const result = await service.sendDailyNotes();
    expect(result).toEqual({ sent: 2, skipped: 0, removed: 0, failed: 0 });
    expect(sender.sent[0]!.message.body).toContain('closer');
    expect(sender.sent[1]!.message.body).toContain('avance de 5 mois');
  });

  it('names a category once a month, and leaves one with a limit to the limit warning', async () => {
    const category = {
      categoryId: 'c1',
      categoryName: 'Restaurants',
      spentMinor: 1_390_000,
      usualByNowMinor: 1_030_000,
      limitMinor: null as number | null,
    };
    note.mockResolvedValue({ note: null, calm: null, category: { category, month: '2026-12' } });
    await service.subscribe('u1', sub('https://push.example/1', 'mk'));
    await service.subscribe('u1', sub('https://push.example/2', 'en'));
    expect(await service.sendDailyNotes()).toMatchObject({ sent: 2 });
    expect(sender.sent[0]!.message.body).toMatch(/^Ресторани: .*3\.600.* повеќе/);
    expect(await service.sendDailyNotes()).toMatchObject({ sent: 0, skipped: 1 });
    repo.named.clear();
    category.limitMinor = 1_500_000;
    expect(await service.sendDailyNotes()).toMatchObject({ sent: 0, skipped: 1 });
  });

  it('writes each device its own day, once per day', async () => {
    await service.subscribe('u1', { ...sub('https://push.example/1'), timeZone: 'Europe/Skopje' });
    await service.subscribe('u1', { ...sub('https://push.example/2'), timeZone: 'Europe/Berlin' });
    await service.subscribe('u1', {
      ...sub('https://push.example/3'),
      timeZone: 'Pacific/Auckland',
    });
    await service.sendDailyNotes();
    // 15:00 UTC is already the early morning of the 13th in Auckland.
    expect(note.mock.calls.map((call) => call[1])).toEqual(['2026-12-12', '2026-12-13']);
  });

  it('skips people with nothing to say and survives one failing user', async () => {
    await service.subscribe('u1', sub('https://push.example/1'));
    await service.subscribe('u2', sub('https://push.example/2'));
    note.mockResolvedValueOnce({ note: null }).mockRejectedValueOnce(new Error('boom'));
    const result = await service.sendDailyNotes();
    expect(result).toEqual({ sent: 0, skipped: 1, removed: 0, failed: 1 });
    expect(sender.sent).toHaveLength(0);
  });

  it('counts failed and gone devices', async () => {
    await service.subscribe('u1', sub('https://push.example/1'));
    await service.subscribe('u1', sub('https://push.example/2'));
    sender.outcomes.set('https://push.example/1', 'failed');
    sender.outcomes.set('https://push.example/2', 'gone');
    expect(await service.sendDailyNotes()).toEqual({ sent: 0, skipped: 0, removed: 1, failed: 1 });
    expect(repo.rows.map((r) => r.endpoint)).toEqual(['https://push.example/1']);
  });
});

describe('localDay', () => {
  it('gives the date where the device is', () => {
    const now = new Date('2026-12-12T23:30:00Z');
    expect(localDay(now, 'UTC')).toBe('2026-12-12');
    expect(localDay(now, 'Europe/Skopje')).toBe('2026-12-13');
    expect(localDay(now, 'America/Los_Angeles')).toBe('2026-12-12');
  });

  it('falls back to UTC for a zone it cannot read', () => {
    expect(localDay(new Date('2026-12-12T23:30:00Z'), 'Not/AZone')).toBe('2026-12-12');
  });
});

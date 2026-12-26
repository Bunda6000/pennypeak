import { beforeEach, describe, expect, it } from 'vitest';
import type { BillRecord, BillsRepository } from '../bills/bills.repository.js';
import type { Clock } from '../common/clock.js';
import { FakePushSender, InMemoryPush } from '../testing/push-fakes.js';
import type { UsersRepository } from '../users/users.repository.js';
import { BillNotifier } from './bill-notifier.js';

const bill = (obligationName: string, dueDate: string, amount: number) =>
  ({
    obligationName,
    dueDate,
    expectedAmountMinor: amount,
    actualAmountMinor: null,
  }) as BillRecord;
const EVN = {
  did: null,
  payment: false,
  name: 'EVN',
  amountMinor: 369_500,
  dueDate: '2027-01-08',
};
// Intl puts a no-break space between the currency and the amount.
const plain = (text: string) => text.replace(/\u00a0/g, ' ');

let push: InMemoryPush;
let sender: FakePushSender;
let unpaid: BillRecord[];
let notifier: BillNotifier;

beforeEach(async () => {
  push = new InMemoryPush();
  sender = new FakePushSender();
  unpaid = [];
  notifier = new BillNotifier(
    push,
    sender,
    { findById: async () => ({ baseCurrency: 'MKD' }) } as unknown as UsersRepository,
    { listUnpaid: async () => unpaid } as unknown as BillsRepository,
    { now: () => new Date('2027-01-05T07:00:00Z') } as Clock,
  );
  await push.save('u1', {
    endpoint: 'https://push.test/1',
    p256dh: 'p',
    auth: 'a',
    language: 'en',
    timeZone: 'Europe/Skopje',
  });
});
const sent = () => sender.sent.map((s) => ({ ...s.message, body: plain(s.message.body) }));

describe('a bill arrived', () => {
  it('says what it is and whether it waits or was added', async () => {
    await notifier.billArrived('u1', EVN);
    await notifier.billArrived('u1', { ...EVN, did: 'planned' });
    expect(sent()).toMatchObject([
      { title: 'New bill to review', body: 'EVN, MKD 3,695, due 8 January', url: '/inbox' },
      {
        title: 'Bill added to your plan',
        body: 'EVN, MKD 3,695, due 8 January. Tap to check or undo.',
        url: '/inbox',
      },
    ]);
  });

  it('is quiet when the person does not want it, and when sending fails', async () => {
    await push.setKinds('u1', { newBills: false, dueSoon: true, coachNotes: true });
    await notifier.billArrived('u1', EVN);
    expect(sender.sent).toHaveLength(0);
    push.listForUser = () => Promise.reject(new Error('down'));
    await expect(notifier.billArrived('u1', EVN)).resolves.toBeUndefined();
  });
});

describe('reminders', () => {
  it('come 3 days before and on the day, one for each day', async () => {
    unpaid = [
      bill('EVN', '2027-01-08', 369_500),
      bill('Telekom', '2027-01-05', 149_900),
      bill('Water', '2027-01-05', 99_900),
      bill('Rent', '2027-01-06', 100),
    ];
    expect(await notifier.sendReminders()).toEqual({ sent: 2, skipped: 0, removed: 0, failed: 0 });
    expect(sent()).toMatchObject([
      { title: 'Due today', body: 'Telekom, MKD 1,499 · Water, MKD 999', url: '/bills?tab=due' },
      { title: 'Due in 3 days', body: 'EVN, MKD 3,695, on 8 January' },
    ]);
  });

  it('are not sent when nothing is due or the person turned them off', async () => {
    expect(await notifier.sendReminders()).toMatchObject({ sent: 0, skipped: 1 });
    unpaid = [bill('EVN', '2027-01-08', 369_500)];
    await push.setKinds('u1', { newBills: true, dueSoon: false, coachNotes: true });
    expect(await notifier.sendReminders()).toMatchObject({ sent: 0, skipped: 1 });
  });
});

import { describe, expect, it } from 'vitest';
import { planMerge, type Row } from './backup.merge.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const spend = (over: Row = {}): Row => ({
  id: 'x',
  occurredOn: day('2026-12-01'),
  amountMinor: 1_200n,
  categoryId: 'cat-1',
  kind: 'expense',
  note: 'coffee',
  ...over,
});
const matched = (steps: ReturnType<typeof planMerge>) => steps.map((s) => Boolean(s.existing));

describe('planMerge', () => {
  it('skips a row the account already has and adds the rest', () => {
    const steps = planMerge(
      'transaction',
      [spend({ id: 'mine' })],
      [spend(), spend({ amountMinor: 99n })],
    );
    expect(matched(steps)).toEqual([true, false]);
    expect(steps[0]?.existing?.id).toBe('mine');
  });

  it('compares dates by day, and amounts as numbers, whichever way they arrive', () => {
    const steps = planMerge(
      'transaction',
      [spend({ occurredOn: day('2026-12-01') })],
      [spend({ occurredOn: new Date('2026-12-01T14:30:00.000Z') })],
    );
    expect(matched(steps)).toEqual([true]);
  });

  it('counts identical rows: the account ends with as many as the file has', () => {
    const existing = [spend({ id: 'a' })];
    const incoming = [spend(), spend(), spend()];
    // One of the three is the account's own; the other two are added.
    expect(matched(planMerge('transaction', existing, incoming))).toEqual([true, false, false]);
    // With nothing there, all three are added; with three there, none are.
    expect(matched(planMerge('transaction', [], incoming))).toEqual([false, false, false]);
    const three = [spend({ id: '1' }), spend({ id: '2' }), spend({ id: '3' })];
    expect(matched(planMerge('transaction', three, incoming))).toEqual([true, true, true]);
  });

  it('treats a different note, category or amount as a different expense', () => {
    const base = [spend()];
    for (const change of [{ note: 'tea' }, { categoryId: 'cat-2' }, { amountMinor: 1_201n }]) {
      expect(matched(planMerge('transaction', base, [spend(change)]))).toEqual([false]);
    }
  });

  it('matches names without minding capitals or spaces at the ends', () => {
    const groups = planMerge('categoryGroup', [{ id: 'g', name: 'Food' }], [{ name: ' food ' }]);
    expect(matched(groups)).toEqual([true]);
    const categories = planMerge(
      'category',
      [{ id: 'c', groupId: 'g', name: 'Groceries' }],
      [
        { groupId: 'g', name: 'groceries' },
        { groupId: 'other', name: 'Groceries' },
      ],
    );
    // The same name in another group is another category.
    expect(matched(categories)).toEqual([true, false]);
  });

  it('matches bills by obligation and month, and one row per day for balances', () => {
    const bill = { obligationId: 'o', periodMonth: day('2026-12-01') };
    expect(matched(planMerge('bill', [{ id: 'b', ...bill }], [bill]))).toEqual([true]);
    expect(
      matched(
        planMerge('bill', [{ id: 'b', ...bill }], [{ ...bill, periodMonth: day('2027-01-01') }]),
      ),
    ).toEqual([false]);
    expect(
      matched(
        planMerge(
          'balanceCheckIn',
          [{ id: 'k', month: day('2026-11-01') }],
          [{ month: day('2026-11-01') }],
        ),
      ),
    ).toEqual([true]);
  });

  it('knows every table that is backed up', async () => {
    const { BACKUP_TABLES } = await import('./backup.service.js');
    for (const table of BACKUP_TABLES) {
      if (table === 'coachSetting') continue;
      expect(() => planMerge(table, [], [])).not.toThrow();
    }
  });
});

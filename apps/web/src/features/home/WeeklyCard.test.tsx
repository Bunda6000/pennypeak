import type { WeeklyCheckResponse, WeeklyQuestion, WeeklyResult } from '@pennypeak/shared';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localDay } from '../../format';
import { perWeek } from './HomeHero';
import { WeeklyCard } from './WeeklyCard';

const auth = vi.hoisted(() => ({ authedSend: vi.fn() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

const today = localDay();
/** Money has a space that does not break. */
const plain = (text?: string | null) => text?.replace(/\u00a0/g, ' ');
const result: WeeklyResult = {
  fromDay: '2027-01-03',
  day: today,
  openingMinor: 15_000_000,
  incomeMinor: 0,
  otherMinor: 0,
  goalsMinor: 0,
  bills: [{ name: 'EVN', amountMinor: 390_000 }],
  carryMinor: 0,
  closingMinor: 12_130_000,
  correctionMinor: 0,
  spentMinor: 2_480_000,
  unsortedMinor: 2_480_000,
};
const check = (change: Partial<WeeklyCheckResponse> = {}): WeeklyCheckResponse => ({
  active: true,
  due: false,
  last: { day: '2027-01-03', balanceMinor: 15_000_000 },
  result: null,
  nextOn: '2099-01-10',
  ...change,
});
const show = (value: WeeklyCheckResponse, offer = false, url = '/') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <WeeklyCard check={value} offer={offer} />
    </MemoryRouter>,
  );
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const ask = (question: WeeklyQuestion) =>
  auth.authedSend.mockResolvedValueOnce({ status: 'ask', question });
const sent = () => auth.authedSend.mock.calls.map((call) => call[2] as object);

describe('WeeklyCard', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    auth.authedSend.mockReset();
    auth.authedSend.mockResolvedValue({ status: 'saved', check: check() });
  });

  it('is offered once, and only when asked to', async () => {
    const off = check({ active: false, last: null });
    show(off);
    expect(screen.queryByText("Don't want to log expenses?")).toBeNull();
    cleanup();
    show(off, true);
    await click('Not now');
    expect(screen.queryByText("Don't want to log expenses?")).toBeNull();
    cleanup();
    show(off, true);
    expect(screen.queryByText("Don't want to log expenses?")).toBeNull();
  });

  it('asks for one number and sends it with the day of the phone', async () => {
    show(check({ due: true }));
    await click('Enter balance');
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByText(/Last time, .*3.*MKD 150,000/)).toBeTruthy();
    await click('Done');
    expect(screen.getByRole('alert').textContent).toMatch(/^Enter an amount/);
    await userEvent.type(within(sheet).getByRole('textbox'), '121,300');
    await click('Done');
    expect(sent()).toEqual([{ balanceMinor: 12_130_000, today }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens from the notification, and can be skipped until the next Sunday', async () => {
    show(check({ due: true }), false, '/?check=1');
    expect(screen.getByRole('dialog')).toBeTruthy();
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Skip this week' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enter balance' })).toBeNull();
  });

  it('shows the sum behind the answer', () => {
    show(check({ last: { day: today, balanceMinor: 12_130_000 }, result }));
    expect(screen.getByText('You spent MKD 24,800 this week')).toBeTruthy();
    expect(plain(screen.getByText('Bills paid (EVN)').nextSibling?.textContent)).toBe(
      '− MKD 3,900',
    );
    expect(plain(screen.getByText('Spent').nextSibling?.textContent)).toBe('MKD 24,800');
  });

  it('does not make up an amount for a week that is not known', () => {
    show(check({ result: { ...result, spentMinor: null } }));
    expect(screen.getByText(/We couldn't tell/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'How we worked it out' })).toBeNull();
  });

  it('asks what other money was, and needs enough of it', async () => {
    ask({ kind: 'more', excessMinor: 4_000_000, bills: [], early: null });
    show(check({ due: true }));
    await click('Enter balance');
    await userEvent.type(screen.getByRole('textbox'), '190000');
    await click('Done');
    expect(await screen.findByText('You have MKD 40,000 more than we expected')).toBeTruthy();
    await click('Other money came in');
    await userEvent.type(screen.getByRole('textbox'), '100');
    await click('Done');
    expect(plain(screen.getByRole('alert').textContent)).toBe('Enter at least MKD 40,000');
    await userEvent.clear(screen.getByRole('textbox'));
    await userEvent.type(screen.getByRole('textbox'), '50000');
    await click('Done');
    expect(sent()[1]).toMatchObject({ reason: { kind: 'money', amountMinor: 5_000_000 } });
  });

  it('keeps earlier answers when a second thing has to be asked', async () => {
    ask({ kind: 'goals', amountMinor: 1_500_000 });
    ask({ kind: 'salary', name: 'Salary', amountMinor: 18_000_000 });
    show(check({ due: true }));
    await click('Enter balance');
    await userEvent.type(screen.getByRole('textbox'), '40000');
    await click('Done');
    await userEvent.click(await screen.findByRole('button', { name: 'No, I moved it' }));
    await userEvent.click(await screen.findByRole('button', { name: 'No, not yet' }));
    expect(sent()[2]).toMatchObject({ goalsInAccount: false, salaryArrived: false });
  });
});

describe('perWeek', () => {
  it('shares what is left over the weeks to come, rounded down', () => {
    expect(perWeek(11_378_000, '2027-01-10')).toBe(3_790_000);
    expect(perWeek(11_378_000, '2027-01-26')).toBeNull();
    expect(perWeek(-5, '2027-01-10')).toBeNull();
  });
});

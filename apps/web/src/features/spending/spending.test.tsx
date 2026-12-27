import type {
  CategoryHistoryResponse,
  CategorySpendingResponse,
  MonthSpendingResponse,
} from '@pennypeak/shared';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AboveUsualCard } from '../home/AboveUsualCard';
import { CategorySpendingPage } from './CategorySpendingPage';
import { byAttention, weekShare } from './categoryState';
import { FromBills, SpendingPage } from './SpendingPage';

const auth = vi.hoisted(() => ({ authedGet: vi.fn(), authedSend: vi.fn(), mode: 'account' }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

const row = (
  categoryName: string,
  units: number,
  usual: number | null,
  state: CategorySpendingResponse['state'],
  change: Partial<CategorySpendingResponse> = {},
): CategorySpendingResponse => ({
  categoryId: categoryName.toLowerCase(),
  categoryName,
  spentMinor: units * 100,
  usualByNowMinor: usual === null ? null : usual * 100,
  usualMonthMinor: usual === null ? null : usual * 180,
  state,
  limitMinor: null,
  limitState: null,
  ...change,
});
const restaurants = row('Restaurants', 13_900, 10_300, 'above');
const view = (change: Partial<MonthSpendingResponse> = {}): MonthSpendingResponse => ({
  month: '2027-01',
  day: 17,
  daysInMonth: 31,
  everydayMinor: 4_880_000,
  unsortedMinor: 0,
  unsortedCategoryId: null,
  billsMinor: 0,
  usualFrom: ['2026-12', '2026-11', '2026-10'],
  readyOn: null,
  categories: [
    row('Groceries', 21_000, 21_500, 'usual'),
    restaurants,
    row('Fuel', 4_000, 5_500, 'below'),
  ],
  ...change,
});
const page = (change: Partial<CategoryHistoryResponse> = {}): CategoryHistoryResponse => ({
  category: { ...restaurants, usualMonthMinor: 1_880_000 },
  month: '2027-01',
  day: 17,
  daysInMonth: 31,
  months: ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01'].map((month, i) => ({
    month,
    amountMinor: (i + 1) * 100_000,
  })),
  suggestedLimitMinor: 1_500_000,
  ...change,
});
const goal = {
  id: 'g',
  name: 'Sea',
  kind: 'target_date',
  priority: 1,
  archived: false,
  targetMinor: 10_000_000,
  remainingMinor: 9_000_000,
  savedMinor: 1_000_000,
  paceMinor: 1_500_000,
};

let month: MonthSpendingResponse;
let history: CategoryHistoryResponse;
let chartsFail: boolean;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 17, 12));
  month = view();
  history = page();
  chartsFail = false;
  auth.authedSend.mockReset();
  auth.authedGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/spending?')) return { ...month, month: path.slice(16, 23) };
    if (path.startsWith('/spending/')) return history;
    if (path === '/goals') return { goals: [goal] };
    if (path.startsWith('/transactions'))
      return { month: '2027-01', totalMinor: 0, transactions: [] };
    if (chartsFail) throw new Error('down');
    if (path.startsWith('/insights/breakdown'))
      return { month: '2027-01', categories: [], top: [] };
    if (path.startsWith('/insights/history')) return { months: [] };
    throw new Error(`Unexpected ${path}`);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const open = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/" element={<AboveUsualCard version={0} />} />
        <Route path="/bills" element={<FromBills />} />
        <Route path="/spending" element={<SpendingPage />} />
        <Route path="/spending/:categoryId" element={<CategorySpendingPage />} />
      </Routes>
    </MemoryRouter>,
  );
const plain = (node: Element) => node.textContent!.replace(/\u00a0/g, ' ');
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));

describe('Home: above your usual', () => {
  const shown = async () => plain(await screen.findByRole('region'));

  it('names what is above, and says that nothing else is', async () => {
    open('/');
    const text = await shown();
    expect(text).toContain('Above your usual');
    expect(text).toContain('RestaurantsMKD 13,900MKD 3,600 more than usual by now');
    expect(text).toContain('Nothing else is above your usual.');
    expect(text).not.toContain('Groceries');
  });

  it('names three at most', async () => {
    month = view({
      categories: ['A', 'B', 'C', 'D', 'E'].map((n, i) => row(n, 9_000 - i, 1_000, 'above')),
    });
    open('/');
    expect(await shown()).toContain('2 more above your usual');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('says that all is as usual only when that is known', async () => {
    const calm = [row('Groceries', 21_000, 21_500, 'usual')];
    month = view({ categories: calm });
    open('/');
    expect(await shown()).toContain('Everything is as usual');
    cleanup();

    month = view({
      categories: [row('Groceries', 21_000, null, null)],
      usualFrom: [],
      readyOn: '2027-03-01',
    });
    open('/');
    let text = await shown();
    expect(text).not.toContain('Everything is as usual');
    expect(text).toMatch(/From .*March.*, PennyPeak can compare/);
    cleanup();

    month = view({ categories: calm, unsortedMinor: 3_000_000 });
    open('/');
    text = await shown();
    expect(text).toContain('Most of it is not sorted yet');
    expect(text).not.toContain('Everything is as usual');
    cleanup();

    month = view({ day: 3, categories: calm.map((c) => ({ ...c, state: null })) });
    open('/');
    expect(await shown()).toContain('too early in the month');
  });

  it('shows a limit instead of the usual', async () => {
    month = view({
      categories: [{ ...restaurants, limitMinor: 1_500_000, limitState: 'heading' }],
    });
    open('/');
    expect(await shown()).toContain('MKD 1,100 left of MKD 15,000');
  });
});

describe('Spending', () => {
  it('lists the categories, the one above its usual first', async () => {
    open('/spending');
    const list = await screen.findByRole('list', { name: 'Categories' });
    const links = within(list).getAllByRole('link');
    expect(links.map(plain)).toEqual([
      'RestaurantsMKD 13,900MKD 3,600 more than usual by now',
      'GroceriesMKD 21,000As usual',
      'FuelMKD 4,000MKD 1,500 less than usual by now',
    ]);
    expect(links[0]!.getAttribute('href')).toBe('/spending/restaurants');
    expect(await screen.findByRole('heading', { name: 'Spending by group' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /whole year in a table/ }).getAttribute('href')).toBe(
      '/budget',
    );
  });

  it('offers to sort when most is not sorted, and opens just those expenses', async () => {
    month = view({ unsortedMinor: 3_000_000, unsortedCategoryId: 'u1', categories: [] });
    open('/spending');
    const link = await screen.findByRole('link', { name: 'Sort it' });
    expect(link.getAttribute('href')).toBe('/spending?tab=expenses&category=u1');
  });

  it('goes back a month, and keeps the list when the charts fail', async () => {
    chartsFail = true;
    open('/spending');
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load the charts.');
    await click('Previous month');
    expect(await screen.findByText('December 2026')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Categories' }).textContent).not.toContain('by now');
  });
});

describe('One category', () => {
  it('suggests a limit with its sum, and sets it with one tap', async () => {
    open('/spending/restaurants');
    const box = await screen.findByRole('region', { name: /Limit it to/ });
    await screen.findByText(/Put it into Sea/);
    expect(plain(box)).toContain('You would keep MKD 3,800 a month, MKD 45,600 a year.');
    expect(plain(box)).toContain('5 months instead of 6');
    expect(plain(box)).not.toContain('already past it');
    auth.authedSend.mockResolvedValue(
      page({
        category: { ...restaurants, limitMinor: 1_500_000, limitState: 'heading' },
        suggestedLimitMinor: null,
      }),
    );
    await click(/^Set limit to/);
    expect(auth.authedSend).toHaveBeenCalledWith(
      'PUT',
      expect.stringContaining('/spending/restaurants/limit'),
      { limitMinor: 1_500_000 },
    );
    const set = plain(await screen.findByRole('region', { name: /13,900 of/ }));
    expect(set).toContain('MKD 1,100 left for 14 days. That is about MKD 550 a week.');
    await click('Remove limit');
    expect(auth.authedSend).toHaveBeenLastCalledWith('PUT', expect.any(String), {
      limitMinor: null,
    });
  });

  it('says when this month is already past the suggestion', async () => {
    history = page({ category: { ...restaurants, spentMinor: 2_400_000 } });
    open('/spending/restaurants');
    expect(await screen.findByText(/already past it this month/)).toBeTruthy();
  });

  it('still offers a limit when it has none to suggest', async () => {
    history = page({ suggestedLimitMinor: null });
    open('/spending/restaurants');
    expect(await screen.findByRole('button', { name: 'Set a limit' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Another amount' })).toBeNull();
  });

  it('takes another amount, and refuses nonsense', async () => {
    open('/spending/restaurants');
    await screen.findByRole('region', { name: /Limit it to/ });
    await click('Another amount');
    const field = screen.getByLabelText('Limit a month (MKD)');
    await userEvent.clear(field);
    await userEvent.type(field, 'abc');
    await click('Save limit');
    expect(await screen.findByText(/Enter an amount above 0/)).toBeTruthy();
    expect(auth.authedSend).not.toHaveBeenCalled();
    await userEvent.clear(field);
    await userEvent.type(field, '14 000');
    auth.authedSend.mockRejectedValue(new Error('down'));
    await click('Save limit');
    expect(await screen.findByText(/The limit was not saved/)).toBeTruthy();
    expect(auth.authedSend.mock.calls[0]![2]).toEqual({ limitMinor: 1_400_000 });
  });
});

describe('the small sums', () => {
  it('puts the biggest difference first and gives a week its share', () => {
    const small = row('Taxi', 3_000, 1_000, 'above');
    expect(byAttention([row('Food', 9_000, 9_000, 'usual'), small, restaurants])[0]).toBe(
      restaurants,
    );
    expect(weekShare(110_000, 14)).toBe(55_000);
    expect(weekShare(110_000, 3)).toBeNull();
    expect(weekShare(-1, 14)).toBeNull();
  });
});

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { routes } from '../../routes';
import { session } from '../../testing/mock-api';
import { chosenCategory, pickCategory } from '../../testing/categoryPicker';
import { AuthProvider } from '../auth/AuthContext';

// Real category ids are UUIDs and the form checks that, so the fake data must look like them.
const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const C3 = '33333333-3333-4333-8333-333333333333';
const C4 = '44444444-4444-4444-8444-444444444444';

interface Tx {
  id: string;
  kind: 'expense' | 'cash_withdrawal';
  categoryId: string;
  categoryName: string;
  amountMinor: number;
  occurredOn: string;
  note: string | null;
}

const tree = {
  groups: [
    {
      id: 'g1',
      name: 'Food',
      archived: false,
      categories: [
        { id: C1, groupId: 'g1', name: 'Groceries', archived: false },
        { id: C2, groupId: 'g1', name: 'Restaurants', archived: false },
      ],
    },
    {
      id: 'g2',
      name: 'Home',
      archived: false,
      categories: [{ id: C3, groupId: 'g2', name: 'Water', archived: false }],
    },
    {
      id: 'g4',
      name: 'Banks',
      archived: false,
      categories: [{ id: C4, groupId: 'g4', name: 'Cash withdrawal', archived: false }],
    },
    { id: 'g3', name: 'Pets', archived: false, categories: [] },
  ],
};

interface Call {
  method: string;
  path: string;
  body?: Record<string, unknown>;
}

function fakeApi(initial: Tx[] = [], categoryTree: typeof tree = tree) {
  const transactions = [...initial];
  const calls: Call[] = [];
  let failNextPost: { status: number; error: Record<string, unknown> } | null = null;
  let unauthorizedNextPost = false;
  let holdNextPost: Promise<void> | null = null;
  let failCategories = 0;
  let failRecent = 0;
  let refreshes = 0;

  const reply = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status });
  const names = new Map(tree.groups.flatMap((g) => g.categories).map((c) => [c.id, c.name]));

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace(/^.*\/api\/v1/, '');
    const method = init?.method ?? 'GET';
    const body = init?.body
      ? (JSON.parse(String(init.body)) as Record<string, unknown>)
      : undefined;
    calls.push({ method, path, ...(body ? { body } : {}) });

    if (path === '/auth/refresh') {
      refreshes += 1;
      return reply(200, { ...session, accessToken: `token-${refreshes}` });
    }
    if (method === 'GET' && path === '/categories') {
      if (failCategories > 0) {
        failCategories -= 1;
        return reply(500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' } });
      }
      return reply(200, categoryTree);
    }
    if (method === 'GET' && path.startsWith('/transactions?month=')) {
      const month = new URLSearchParams(path.split('?')[1]).get('month');
      return reply(200, { month, transactions: [], totalMinor: 0 });
    }
    if (method === 'GET' && path.startsWith('/transactions')) {
      if (failRecent > 0) {
        failRecent -= 1;
        return reply(500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' } });
      }
      const newest = [...transactions].reverse();
      return reply(200, { transactions: newest.slice(0, 10) });
    }
    if (method === 'POST' && path === '/transactions') {
      if (holdNextPost) {
        const gate = holdNextPost;
        holdNextPost = null;
        await gate;
      }
      if (unauthorizedNextPost) {
        unauthorizedNextPost = false;
        return reply(401, { error: { code: 'UNAUTHORIZED', message: 'Please log in.' } });
      }
      if (failNextPost) {
        const { status, error } = failNextPost;
        failNextPost = null;
        return reply(status, { error });
      }
      const created: Tx = {
        id: `t${transactions.length + 1}`,
        kind: body?.kind === 'cash_withdrawal' ? 'cash_withdrawal' : 'expense',
        categoryId: String(body?.categoryId),
        categoryName: names.get(String(body?.categoryId)) ?? '?',
        amountMinor: Number(body?.amountMinor),
        occurredOn: String(body?.occurredOn),
        note: typeof body?.note === 'string' ? body.note : null,
      };
      transactions.push(created);
      return reply(201, created);
    }
    throw new Error(`Unexpected API call: ${method} ${path}`);
  });

  vi.stubGlobal('fetch', fetchMock);
  return {
    calls,
    posts: () => calls.filter((c) => c.method === 'POST' && c.path === '/transactions'),
    count: (path: string) => calls.filter((c) => c.method === 'GET' && c.path === path).length,
    failNextPostWith: (status: number, error: Record<string, unknown>) => {
      failNextPost = { status, error };
    },
    expireLoginOnce: () => {
      unauthorizedNextPost = true;
    },
    holdNextPost: () => {
      let release!: () => void;
      holdNextPost = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
    failCategoriesOnce: () => {
      failCategories = 1;
    },
    failRecentOnce: () => {
      failRecent = 1;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 8, 12, 0, 0)); // 8 Nov 2026, local time
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetLanguage();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(initial: Tx[] = [], path = '/expenses/new', categoryTree: typeof tree = tree) {
  const api = fakeApi(initial, categoryTree);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return { api, router, user: userEvent.setup() };
}

const amountBox = () => screen.getByLabelText('Amount (MKD)') as HTMLInputElement;
const dayBox = () => screen.getByLabelText('Date') as HTMLInputElement;
const noteBox = () => screen.getByLabelText('Note (optional)') as HTMLInputElement;
const saveButton = () => screen.getByRole('button', { name: 'Save expense' });

async function ready() {
  await screen.findByLabelText('Amount (MKD)');
}

describe('in Macedonian', () => {
  it('shows the labels, the type chips and the default category names in Macedonian', async () => {
    setLanguage('mk');
    setup();
    await screen.findByLabelText('Износ (MKD)');
    expect(screen.getByRole('heading', { name: 'Додај трошок' })).toBeTruthy();
    expect(screen.getByLabelText('Датум')).toBeTruthy();
    expect(screen.getByLabelText('Категорија')).toBeTruthy();
    expect(screen.getByLabelText('Поткатегорија')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Подигање готовина' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Зачувај трошок' })).toBeTruthy();
  });
});

describe('the form', () => {
  it("starts with the amount focused, today's date, and the categories grouped", async () => {
    setup();
    await ready();

    expect(document.activeElement).toBe(amountBox());
    expect(dayBox().value).toBe('2026-11-08');
    expect(noteBox().value).toBe('');
    const user = userEvent.setup();
    for (const name of ['Groceries', 'Restaurants', 'Water']) await pickCategory(user, name);
    expect(screen.getByText('Food')).toBeTruthy();
    expect(screen.getAllByText('Home').length).toBeGreaterThan(0);
    // A group with nothing to pick is not shown.
    expect(screen.queryByText('Pets')).toBeNull();
  });

  it('shows no estimate for an empty amount, zero, or a cleared date', async () => {
    const { user } = setup();
    await ready();
    expect(screen.queryByText(/≈/)).toBeNull();

    await user.type(amountBox(), '0');
    expect(screen.queryByText(/≈/)).toBeNull();

    await user.clear(amountBox());
    await user.type(amountBox(), '100');
    fireEvent.change(dayBox(), { target: { value: '' } });
    expect(screen.queryByText(/≈/)).toBeNull();
  });
});

describe('category dropdowns', () => {
  it('keeps the subcategory dropdown off until a category is chosen, then lists only its items', async () => {
    const { user } = setup();
    await ready();
    const group = screen.getByLabelText('Category') as HTMLSelectElement;
    const item = screen.getByLabelText('Subcategory') as HTMLSelectElement;
    expect(item.disabled).toBe(true);

    await user.selectOptions(group, 'Food');
    expect(item.disabled).toBe(false);
    expect(Array.from(item.options).map((o) => o.textContent)).toEqual([
      'Choose…',
      'Groceries',
      'Restaurants',
    ]);
    expect(item.value).toBe('');
  });

  it('selects the only subcategory of a category by itself, and leaves out empty categories', async () => {
    const { user } = setup();
    await ready();
    const group = screen.getByLabelText('Category') as HTMLSelectElement;
    expect(Array.from(group.options).map((o) => o.textContent)).not.toContain('Pets');

    await user.selectOptions(group, 'Home');
    expect(chosenCategory()).toBe('Water');
  });
});

describe('saving', () => {
  it('saves in three steps: amount, category, Save', async () => {
    const { user, api } = setup();
    await ready();

    await user.type(amountBox(), '450');
    await pickCategory(user, 'Groceries');
    await user.click(saveButton());

    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'Saved: MKD 450 · Groceries',
    );
    expect(api.posts()).toEqual([
      {
        method: 'POST',
        path: '/transactions',
        body: { categoryId: C1, amountMinor: 45_000, occurredOn: '2026-11-08' },
      },
    ]);
  });

  it('accepts cents, in either decimal style, and sends hundredths', async () => {
    const { user, api } = setup();
    await ready();

    await user.type(amountBox(), '1.250,75');
    await pickCategory(user, 'Groceries');
    await user.click(saveButton());

    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'Saved: MKD\u00a01,250.75 · Groceries',
    );
    expect(api.posts()[0]!.body).toMatchObject({ amountMinor: 125_075 });
  });

  it('clears the amount and note, keeps category and date, and puts the cursor back on the amount', async () => {
    const { user } = setup();
    await ready();
    await user.type(amountBox(), '450');
    await user.type(noteBox(), 'Vero');
    await pickCategory(user, 'Restaurants');
    fireEvent.change(dayBox(), { target: { value: '2026-11-05' } });
    await user.click(saveButton());
    await screen.findByRole('status');

    expect(amountBox().value).toBe('');
    expect(noteBox().value).toBe('');
    expect(chosenCategory()).toBe('Restaurants');
    expect(dayBox().value).toBe('2026-11-05');
    expect(document.activeElement).toBe(amountBox());
  });

  it('sends the note and the chosen date, and understands thousands separators', async () => {
    const { user, api } = setup();
    await ready();
    await user.type(amountBox(), '1,250');
    await user.type(noteBox(), '  weekly shop  ');
    await pickCategory(user, 'Water');
    fireEvent.change(dayBox(), { target: { value: '2026-11-01' } });
    await user.click(saveButton());
    await screen.findByRole('status');

    expect(api.posts()[0]!.body).toEqual({
      categoryId: C3,
      amountMinor: 125_000,
      occurredOn: '2026-11-01',
      note: 'weekly shop',
    });
  });

  it('shows the new expense in the recent list, with euros', async () => {
    const { user } = setup();
    await ready();
    expect(await screen.findByText('No expenses yet.')).toBeTruthy();

    await user.type(amountBox(), '1230');
    await user.type(noteBox(), 'Vero');
    await pickCategory(user, 'Groceries');
    await user.click(saveButton());

    const list = await screen.findByRole('list');
    const item = within(list).getByText('Groceries').closest('li')!;
    expect(within(item).getByText('Vero')).toBeTruthy();
    expect(within(item).getByText('Nov 8, 2026')).toBeTruthy();
    expect(within(item).getByText('MKD 1,230')).toBeTruthy();
    expect(screen.queryByText('No expenses yet.')).toBeNull();
  });

  it('sends only one request when Save is pressed twice quickly', async () => {
    const { user, api } = setup();
    await ready();
    await user.type(amountBox(), '99');
    await pickCategory(user, 'Groceries');
    const release = api.holdNextPost();

    await user.click(saveButton());
    const saving = screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement;
    expect(saving.disabled).toBe(true);
    await user.click(saving);
    release();

    await screen.findByRole('status');
    expect(api.posts()).toHaveLength(1);
    expect(saveButton().textContent).toBe('Save expense');
  });

  it('renews an expired login and saves once', async () => {
    const { user, api } = setup();
    await ready();
    await user.type(amountBox(), '75');
    await pickCategory(user, 'Groceries');
    api.expireLoginOnce();
    await user.click(saveButton());

    await screen.findByRole('status');
    expect(api.posts()).toHaveLength(2); // refused once, then accepted with the new token
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await screen.findByText('MKD 75')).toBeTruthy();
  });
});

describe('checking before sending', () => {
  it('asks for an amount and a category when both are missing, and sends nothing', async () => {
    const { user, api } = setup();
    await ready();
    await user.click(saveButton());

    expect(screen.getByText('Enter an amount')).toBeTruthy();
    expect(screen.getByText('Choose a category')).toBeTruthy();
    expect(api.posts()).toEqual([]);
  });

  it.each([
    ['12.3456', 'Use digits only, for example 1250.50'],
    ['0', 'Enter an amount above 0'],
    ['abc', 'Use digits only, for example 1250.50'],
    ['100000001', 'Amount must be at most 100,000,000'],
  ])('refuses an amount of %j', async (typed, message) => {
    const { user, api } = setup();
    await ready();
    await user.type(amountBox(), typed);
    await pickCategory(user, 'Groceries');
    await user.click(saveButton());

    expect(screen.getByText(message)).toBeTruthy();
    expect(api.posts()).toEqual([]);
    expect(amountBox().value).toBe(typed);
  });

  it('asks for a date when it was cleared', async () => {
    const { user, api } = setup();
    await ready();
    await user.type(amountBox(), '50');
    await pickCategory(user, 'Groceries');
    fireEvent.change(dayBox(), { target: { value: '' } });
    await user.click(saveButton());

    expect(screen.getByText('Choose a date')).toBeTruthy();
    expect(api.posts()).toEqual([]);
  });

  it('removes the messages once the form is correct', async () => {
    const { user } = setup();
    await ready();
    await user.click(saveButton());
    expect(screen.getByText('Enter an amount')).toBeTruthy();

    await user.type(amountBox(), '50');
    await pickCategory(user, 'Groceries');
    await user.click(saveButton());

    await screen.findByRole('status');
    expect(screen.queryByText('Enter an amount')).toBeNull();
    expect(screen.queryByText('Choose a category')).toBeNull();
  });
});

describe('when the server says no', () => {
  it("shows the server's field message and keeps what was typed", async () => {
    const { user, api } = setup();
    await ready();
    await user.type(amountBox(), '450');
    await user.type(noteBox(), 'keep me');
    await pickCategory(user, 'Groceries');
    api.failNextPostWith(400, {
      code: 'VALIDATION_FAILED',
      message: 'Some fields are invalid.',
      details: { occurredOn: 'Date cannot be in the future' },
    });
    await user.click(saveButton());

    expect(await screen.findByText('Date cannot be in the future')).toBeTruthy();
    expect(amountBox().value).toBe('450');
    expect(noteBox().value).toBe('keep me');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reloads the categories when the chosen one is no longer available', async () => {
    const { user, api } = setup();
    await ready();
    await user.type(amountBox(), '450');
    await pickCategory(user, 'Groceries');
    const before = api.count('/categories');
    api.failNextPostWith(409, {
      code: 'CONFLICT',
      message: 'This category is archived. Pick another one.',
    });
    await user.click(saveButton());

    expect(await screen.findByText('This category is archived. Pick another one.')).toBeTruthy();
    await waitFor(() => expect(api.count('/categories')).toBeGreaterThan(before));
    await waitFor(() => expect(chosenCategory()).not.toBe('Groceries'));
    expect(amountBox().value).toBe('450');
  });

  it('shows a general message for an unexpected failure and allows trying again', async () => {
    const { user, api } = setup();
    await ready();
    await user.type(amountBox(), '450');
    await pickCategory(user, 'Groceries');
    api.failNextPostWith(500, {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
    });
    await user.click(saveButton());

    expect(
      await screen.findByText('The server had a problem. Please try again in a moment.'),
    ).toBeTruthy();
    await user.click(saveButton());
    await screen.findByRole('status');
    expect(
      screen.queryByText('The server had a problem. Please try again in a moment.'),
    ).toBeNull();
  });
});

describe('loading', () => {
  it('lists recent expenses, newest first', async () => {
    setup([
      {
        id: 't1',
        kind: 'expense',
        categoryId: C1,
        categoryName: 'Groceries',
        amountMinor: 10_000,
        occurredOn: '2026-11-01',
        note: null,
      },
      {
        id: 't2',
        kind: 'expense',
        categoryId: C3,
        categoryName: 'Water',
        amountMinor: 64_000,
        occurredOn: '2026-11-05',
        note: 'Oct bill',
      },
    ]);
    await ready();

    const items = await screen.findAllByRole('listitem');
    const rows = items.filter((li) => li.textContent?.includes('MKD')).map((li) => li.textContent);
    expect(rows[0]).toContain('Water');
    expect(rows[0]).toContain('Oct bill');
    expect(rows[1]).toContain('Groceries');
  });

  it('offers a retry when the categories cannot be loaded', async () => {
    const api = fakeApi();
    api.failCategoriesOnce();
    const router = createMemoryRouter(routes, { initialEntries: ['/expenses/new'] });
    render(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
    );
    const user = userEvent.setup();

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Could not load your categories.',
    );
    expect(screen.queryByLabelText('Amount (MKD)')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await ready();
    await pickCategory(user, 'Groceries');
  });

  it('still lets you add an expense when the recent list cannot be loaded', async () => {
    const api = fakeApi();
    api.failRecentOnce();
    const router = createMemoryRouter(routes, { initialEntries: ['/expenses/new'] });
    render(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
    );
    const user = userEvent.setup();
    await ready();

    expect(await screen.findByText(/Could not load recent expenses/)).toBeTruthy();
    await user.type(amountBox(), '30');
    await pickCategory(user, 'Groceries');
    await user.click(saveButton());
    await screen.findByRole('status');
    expect(api.posts()).toHaveLength(1);
  });
});

describe('getting there', () => {
  it('is reachable from the add button, for cash withdrawals', async () => {
    const { user, router } = setup([], '/');
    await user.click(await screen.findByRole('button', { name: 'Add an expense or bill' }));
    await user.click(screen.getByRole('button', { name: /Type an expense/ }));
    await user.click(await screen.findByRole('link', { name: 'Withdraw cash' }));

    expect(router.state.location.pathname).toBe('/expenses/new');
    await ready();
  });
});

describe('withdrawing cash', () => {
  const kindRadio = (name: string) => screen.getByRole('radio', { name }) as HTMLInputElement;

  it('starts as a plain expense', async () => {
    setup();
    await ready();
    expect(kindRadio('Expense').checked).toBe(true);
    expect(kindRadio('Withdraw cash').checked).toBe(false);
    expect(chosenCategory()).not.toBe('Cash withdrawal');
  });

  it('selects the Cash withdrawal category, explains itself, and saves as a cash withdrawal', async () => {
    const { user, api } = setup();
    await ready();
    await user.click(kindRadio('Withdraw cash'));

    expect(chosenCategory()).toBe('Cash withdrawal');
    expect(
      screen.getByText('Money taken out of the bank account. It counts as an expense.'),
    ).toBeTruthy();

    await user.type(amountBox(), '5000');
    await user.click(saveButton());
    await screen.findByRole('status');

    expect(api.posts()[0]!.body).toEqual({
      categoryId: C4,
      amountMinor: 500_000,
      occurredOn: '2026-11-08',
      kind: 'cash_withdrawal',
    });
  });

  it('keeps what was typed when switching type, and clears the category when switching back', async () => {
    const { user, api } = setup();
    await ready();
    await user.type(amountBox(), '700');
    await user.click(kindRadio('Withdraw cash'));
    expect(amountBox().value).toBe('700');
    expect(chosenCategory()).toBe('Cash withdrawal');

    await user.click(kindRadio('Expense'));
    expect(amountBox().value).toBe('700');
    expect(chosenCategory()).not.toBe('Cash withdrawal');
    expect(screen.queryByText(/Money taken out of the bank account/)).toBeNull();

    await pickCategory(user, 'Groceries');
    await user.click(saveButton());
    await screen.findByRole('status');
    expect(api.posts()[0]!.body).toEqual({
      categoryId: C1,
      amountMinor: 70_000,
      occurredOn: '2026-11-08',
    });
  });

  it('allows another category for the withdrawal', async () => {
    const { user, api } = setup();
    await ready();
    await user.click(kindRadio('Withdraw cash'));
    await pickCategory(user, 'Water');
    await user.type(amountBox(), '100');
    await user.click(saveButton());
    await screen.findByRole('status');

    expect(api.posts()[0]!.body).toMatchObject({ categoryId: C3, kind: 'cash_withdrawal' });
  });

  it('selects nothing, and asks for a category, when there is no Cash withdrawal category', async () => {
    const withoutIt = { groups: tree.groups.filter((group) => group.id !== 'g4') };
    const { user, api } = setup([], '/expenses/new', withoutIt);
    await ready();
    await user.click(kindRadio('Withdraw cash'));
    await user.type(amountBox(), '100');
    await user.click(saveButton());

    expect(screen.getByText('Choose a category')).toBeTruthy();
    expect(api.posts()).toEqual([]);
  });

  it('stays a cash withdrawal for the next entry after a save', async () => {
    const { user, api } = setup();
    await ready();
    await user.click(kindRadio('Withdraw cash'));
    await user.type(amountBox(), '1000');
    await user.click(saveButton());
    await screen.findByRole('status');
    await user.type(amountBox(), '2000');
    await user.click(saveButton());
    await waitFor(() => expect(api.posts()).toHaveLength(2));

    expect(api.posts().map((p) => p.body?.kind)).toEqual(['cash_withdrawal', 'cash_withdrawal']);
  });
});

describe('getting to all expenses', () => {
  it('links from the Add expense screen to the full list', async () => {
    const { user, router } = setup();
    await ready();
    await user.click(screen.getByRole('link', { name: '← Bills' }));
    await waitFor(() => expect(router.state.location.search).toBe('?tab=expenses'));
    expect(await screen.findByRole('heading', { name: 'November 2026' })).toBeTruthy();
  });
});

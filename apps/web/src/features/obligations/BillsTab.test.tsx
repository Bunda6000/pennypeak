import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { localDay } from '../../format';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { routes } from '../../routes';
import { session } from '../../testing/mock-api';
import { AuthProvider } from '../auth/AuthContext';
import { formatDueDate } from './obligationText';

// Mid-month: near its end, "in 5 days" is a bill of the next month and not on this screen.
vi.useFakeTimers({ now: new Date(2026, 11, 12, 10), toFake: ['Date'] });
afterAll(() => {
  vi.useRealTimers();
});

const TODAY = localDay();

/** The day `offset` days from today, "YYYY-MM-DD". */
function day(offset: number): string {
  const now = new Date();
  return localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
}

interface FakeBill {
  id: string;
  name: string;
  payee?: string | null;
  dueDate: string;
  expected: number;
  actual?: number | null;
  ref?: string | null;
  paid?: { on: string; amount: number } | null;
  oneTime?: boolean;
}

const bill = (id: string, name: string, dueOffset: number, expected = 4_500): FakeBill => ({
  id,
  name,
  payee: null,
  dueDate: day(dueOffset),
  expected,
});

interface Call {
  method: string;
  path: string;
  body?: Record<string, unknown>;
}

interface Failure {
  status: number;
  error: { code: string; message: string; details?: Record<string, string> };
}

function fakeApi(initial: FakeBill[]) {
  const data: FakeBill[] = initial.map((b) => ({ actual: null, ref: null, paid: null, ...b }));
  const calls: Call[] = [];
  let failLoads = 0;
  let fail: Failure | null = null;
  let hold: Promise<void> | null = null;

  const reply = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status });
  const failure = (f: Failure) => reply(f.status, { error: f.error });

  const amountOf = (b: FakeBill) => b.paid?.amount ?? b.actual ?? b.expected;
  const response = (b: FakeBill, asOf = TODAY) => ({
    id: b.id,
    obligationId: `o-${b.id}`,
    obligationName: b.name,
    payee: b.payee ?? null,
    categoryId: 'c1',
    categoryName: 'Electricity',
    period: b.dueDate.slice(0, 7),
    dueDate: b.dueDate,
    expectedAmountMinor: b.expected * 100,
    actualAmountMinor: b.actual == null ? null : b.actual * 100,
    invoiceRef: b.ref ?? null,
    amountMinor: amountOf(b) * 100,
    status: b.paid ? 'paid' : b.dueDate < asOf ? 'overdue' : 'due',
    paidOn: b.paid?.on ?? null,
    transactionId: b.paid ? `tx-${b.id}` : null,
    oneTime: b.oneTime ?? false,
  });
  const byDue = (a: FakeBill, b: FakeBill) => a.dueDate.localeCompare(b.dueDate);

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace(/^.*\/api\/v1/, '');
    const method = init?.method ?? 'GET';
    const body = init?.body
      ? (JSON.parse(String(init.body)) as Record<string, unknown>)
      : undefined;
    calls.push({ method, path, ...(body ? { body } : {}) });

    if (path === '/auth/refresh') return reply(200, session);
    if (method === 'POST' && path === '/bills/sync') return reply(200, { created: 0 });

    if (method === 'GET' && path.startsWith('/bills/inbox')) {
      if (failLoads > 0) {
        failLoads -= 1;
        return reply(500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' } });
      }
      const query = new URLSearchParams(path.split('?')[1]);
      const tab = query.get('tab') as 'due' | 'overdue' | 'paid';
      const asOf = query.get('asOf') ?? TODAY;
      const unpaid = data.filter((b) => !b.paid).sort(byDue);
      const paid = data.filter((b) => b.paid).sort((a, b) => b.paid!.on.localeCompare(a.paid!.on));
      const due = unpaid.filter((b) => b.dueDate >= asOf);
      const overdue = unpaid.filter((b) => b.dueDate < asOf);
      const list = tab === 'due' ? due : tab === 'overdue' ? overdue : paid.slice(0, 50);
      return reply(200, {
        tab,
        bills: list.map((b) => response(b, asOf)),
        counts: { due: due.length, overdue: overdue.length, paid: paid.length },
      });
    }

    if (method === 'GET' && path.startsWith('/bills?month=')) {
      const query = new URLSearchParams(path.split('?')[1]);
      const asOf = query.get('asOf') ?? TODAY;
      const month = query.get('month');
      return reply(200, {
        bills: data
          .filter((b) => b.dueDate.slice(0, 7) === month)
          .sort(byDue)
          .map((b) => response(b, asOf)),
      });
    }

    const write = async () => {
      if (hold) {
        const gate = hold;
        hold = null;
        await gate;
      }
      if (fail) {
        const f = fail;
        fail = null;
        return failure(f);
      }
      return null;
    };

    if (method === 'POST' && path === '/bills/pay') {
      const refused = await write();
      if (refused) return refused;
      const ids = body?.billIds as string[];
      for (const id of ids) {
        const b = data.find((x) => x.id === id)!;
        b.paid = { on: String(body?.paidOn), amount: b.actual ?? b.expected };
      }
      return reply(200, { bills: ids.map((id) => response(data.find((x) => x.id === id)!)) });
    }
    const entry = /^\/obligations\/o-(.+)$/.exec(path);
    if (entry && method === 'DELETE') {
      data.splice(
        data.findIndex((b) => b.id === entry[1]),
        1,
      );
      return new Response(null, { status: 204 });
    }
    const one = /^\/bills\/([^/]+)(\/pay|\/undo-payment)?$/.exec(path);
    if (one) {
      const b = data.find((x) => x.id === one[1])!;
      const refused = await write();
      if (refused) return refused;
      if (method === 'POST' && one[2] === '/pay') {
        b.paid = {
          on: String(body?.paidOn ?? TODAY),
          amount:
            body?.amountMinor === undefined
              ? (b.actual ?? b.expected)
              : Number(body.amountMinor) / 100,
        };
        return reply(200, response(b));
      }
      if (method === 'POST' && one[2] === '/undo-payment') {
        b.paid = null;
        return reply(200, response(b));
      }
      if (method === 'PATCH') {
        if (body && 'actualAmountMinor' in body)
          b.actual = body.actualAmountMinor === null ? null : Number(body.actualAmountMinor) / 100;
        if (body && 'invoiceRef' in body) b.ref = body.invoiceRef as string | null;
        return reply(200, response(b));
      }
    }
    return reply(404, { error: { code: 'NOT_FOUND', message: 'Not found' } });
  });
  vi.stubGlobal('fetch', fetchMock);

  return {
    calls,
    data,
    paths: () => calls.map((c) => `${c.method} ${c.path}`),
    writes: () =>
      calls.filter(
        (c) => c.method !== 'GET' && c.path !== '/auth/refresh' && c.path !== '/bills/sync',
      ),
    failLoadsOnce: () => {
      failLoads = 1;
    },
    failNextWrite: (f: Failure) => {
      fail = f;
    },
    holdNextWrite: () => {
      let release!: () => void;
      hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}

function renderPage(path = '/bills') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const rowOf = (name: string) => screen.getByText(name).closest('li')!;
type User = ReturnType<typeof userEvent.setup>;
/** The row itself is a button that opens the bill in place. */
const rowButton = (name: string) =>
  screen
    .getAllByRole('button')
    .find(
      (b) => b.hasAttribute('aria-expanded') && within(b).queryByText(name),
    ) as HTMLButtonElement;
const openBill = (user: User, name: string) => user.click(rowButton(name));
const openDetails = async (user: User, name: string) => {
  await openBill(user, name);
  await user.click(screen.getByRole('button', { name: `Enter invoice details for ${name}` }));
};
const payButton = (name: string) =>
  screen.getByRole('button', { name: `Mark ${name} as paid` }) as HTMLButtonElement;
const paySeveral = (user: User) => user.click(screen.getByRole('button', { name: 'Pay several' }));

const tabButton = (name: RegExp) => screen.getByRole('tab', { name });

async function loaded() {
  await screen.findByRole('tablist', { name: 'Bills' });
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
}

const typeInto = async (user: ReturnType<typeof userEvent.setup>, label: RegExp, text: string) => {
  const box = screen.getByLabelText(label);
  await user.clear(box);
  if (text) await user.type(box, text);
};

describe('BillsPage: Macedonian', () => {
  afterEach(() => {
    localStorage.clear();
    resetLanguage();
  });

  it('shows the tabs, the bill and its due date in Macedonian', async () => {
    setLanguage('mk');
    fakeApi([bill('b1', 'Струја', 0)]);
    renderPage();
    await screen.findByText('Струја');
    expect(screen.getByRole('tab', { name: 'За плаќање' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Означи ја Струја како платена' })).toBeTruthy();
    expect(
      screen.getByText(/^Доспева \d+ (јан|фев|мар|апр|мај|јун|јул|авг|сеп|окт|ное|дек)/),
    ).toBeTruthy();
  });
});

describe('BillsPage: showing', () => {
  it("catches up first, then asks for late bills and this month's, by the phone's own day", async () => {
    const api = fakeApi([bill('b1', 'Electricity', 0)]);
    renderPage();
    await loaded();
    const order = api.paths();
    expect(order.indexOf('POST /bills/sync')).toBeGreaterThan(-1);
    expect(order.indexOf('POST /bills/sync')).toBeLessThan(
      order.indexOf(`GET /bills/inbox?tab=overdue&asOf=${TODAY}`),
    );
    expect(screen.getByText('Electricity')).toBeTruthy();
  });

  it('is a part of Spending, opening on what to pay', async () => {
    fakeApi([bill('b1', 'Electricity', 0)]);
    renderPage();
    await loaded();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Categories',
      'Expenses',
      'Bills',
      'To pay',
      'Recurring',
    ]);
    expect(tabButton(/^To pay/).getAttribute('aria-selected')).toBe('true');
  });

  it('opens the right tab for addresses from before', async () => {
    fakeApi([]);
    renderPage('/bills?tab=overdue');
    await loaded();
    expect(tabButton(/^To pay/).getAttribute('aria-selected')).toBe('true');
    cleanup();
    fakeApi([]);
    renderPage('/bills?tab=expenses');
    await screen.findByRole('tablist', { name: 'Spending' });
    expect(tabButton(/^Expenses/).getAttribute('aria-selected')).toBe('true');
  });

  it('a bill due yesterday is late, one due today is not', async () => {
    fakeApi([bill('b1', 'Today', 0), bill('b2', 'Yesterday', -1)]);
    renderPage();
    await loaded();
    expect(
      within(screen.getByRole('list', { name: 'Overdue' })).getByText('Yesterday'),
    ).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Due' })).getByText('Today')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Late (1)' })).toBeTruthy();
  });

  it('folds a long list of late bills, and shows all on request', async () => {
    fakeApi(Array.from({ length: 5 }, (_, i) => bill(`b${i}`, `Bill ${i}`, -10 - i)));
    renderPage();
    await loaded();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 5 late bills' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
  });

  it('shows what each bill is: due date, payee, amount', async () => {
    fakeApi([{ ...bill('b1', 'Electricity', 5), payee: 'EVN' }]);
    renderPage();
    await loaded();
    const row = within(rowOf('Electricity'));
    expect(row.getByText(`Due ${formatDueDate({ dueDate: day(5) })} · EVN`)).toBeTruthy();
    expect(row.getByText('MKD 4,500')).toBeTruthy();
  });

  it('says how many days late an overdue bill is, in the singular too', async () => {
    fakeApi([bill('b1', 'Rent', -3), bill('b2', 'Water', -1)]);
    renderPage();
    await loaded();
    expect(within(rowOf('Rent')).getByText('3 days late')).toBeTruthy();
    expect(within(rowOf('Water')).getByText('1 day late')).toBeTruthy();
  });

  it('puts the oldest overdue bill first and shows the total of the tab', async () => {
    fakeApi([bill('b1', 'Newer', -2, 1_000), bill('b2', 'Older', -9, 2_000)]);
    renderPage();
    await loaded();
    const names = screen
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.font-medium')!.textContent);
    expect(names).toEqual(['Older', 'Newer']);
    expect(screen.getByText(/Total:/).textContent).toContain('MKD 3,000');
  });

  it('shows a friendly line when there is nothing to pay', async () => {
    fakeApi([]);
    renderPage();
    await loaded();
    expect(screen.getByText(/Nothing is due/)).toBeTruthy();
  });

  it('shows an error with a way to try again', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 5)]);
    api.failLoadsOnce();
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Could not load your bills.');
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Try again' }));
    await loaded();
    expect(screen.getByText('Electricity')).toBeTruthy();
  });

  it('links to the recurring bills, and the home screen links here', async () => {
    fakeApi([]);
    const router = renderPage('/');
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('link', { name: 'Spending' }))[0]!);
    await waitFor(() => expect(router.state.location.pathname).toBe('/spending'));
    await user.click(screen.getByRole('tab', { name: 'Bills' }));
    await loaded();
    await user.click(screen.getByRole('tab', { name: 'Recurring' }));
    await waitFor(() => expect(router.state.location.search).toBe('?tab=recurring'));
  });
});

describe('BillsPage: paying one bill', () => {
  it('asks for the day and amount, starting with today and the bill amount', async () => {
    fakeApi([bill('b1', 'Electricity', 2, 4_500)]);
    renderPage();
    await loaded();
    await openBill(userEvent.setup(), 'Electricity');
    expect((screen.getByLabelText('Paid on') as HTMLInputElement).value).toBe(TODAY);
    expect((screen.getByLabelText(/Amount paid/) as HTMLInputElement).value).toBe('4500');
  });

  it('pays with the default day and amount, and the bill leaves the list', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2), bill('b2', 'Water', 5)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openBill(user, 'Electricity');
    await user.click(screen.getByRole('button', { name: 'Mark as paid' }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0]).toMatchObject({
      method: 'POST',
      path: '/bills/b1/pay',
      body: { paidOn: TODAY, amountMinor: 450_000 },
    });
    await waitFor(() => expect(screen.queryByText('Electricity')).toBeNull());
    expect(screen.getByText('Water')).toBeTruthy();
  });

  it('pays the day and the amount that were typed', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openBill(user, 'Electricity');
    await typeInto(user, /Amount paid/, '4,380');
    const date = screen.getByLabelText('Paid on');
    await user.clear(date);
    await user.type(date, day(-1));
    await user.click(screen.getByRole('button', { name: 'Mark as paid' }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0]!.body).toEqual({ paidOn: day(-1), amountMinor: 438_000 });
  });

  it('pays with one tap for what it costs, and Undo opens it again', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 0), bill('b2', 'Water', 0)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    const release = api.holdNextWrite();
    await user.click(payButton('Electricity'));
    // It looks paid at once, before the server has answered.
    expect(payButton('Electricity').className).toContain('pp-pulse');
    release();
    await waitFor(() => expect(screen.queryByText('Electricity')).toBeNull());
    expect(api.writes()[0]).toMatchObject({ method: 'POST', path: '/bills/b1/pay', body: {} });
    expect(screen.getByText('Electricity marked as paid')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Electricity')).toBeTruthy();
    expect(api.writes()[1]).toMatchObject({ method: 'POST', path: '/bills/b1/undo-payment' });
  });

  it('goes back to unpaid, with the reason, when the server refuses', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 0)]);
    renderPage();
    await loaded();
    api.failNextWrite({
      status: 500,
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' },
    });
    await userEvent.setup().click(payButton('Electricity'));
    expect((await screen.findByRole('alert')).textContent).toContain('The server had a problem');
    expect(payButton('Electricity').disabled).toBe(false);
  });

  it('checks the amount and the day before sending anything', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openBill(user, 'Electricity');
    const submit = () => user.click(screen.getByRole('button', { name: 'Mark as paid' }));

    await typeInto(user, /Amount paid/, '');
    await submit();
    expect(screen.getAllByRole('alert')[0]!.textContent).toMatch(/Enter an amount/);

    await typeInto(user, /Amount paid/, '12.3456');
    await submit();
    expect(screen.getAllByRole('alert')[0]!.textContent).toMatch(/digits only/);

    await typeInto(user, /Amount paid/, '0');
    await submit();
    expect(screen.getAllByRole('alert')[0]!.textContent).toMatch(/above 0/);

    await typeInto(user, /Amount paid/, '4500');
    await user.clear(screen.getByLabelText('Paid on'));
    await submit();
    expect(screen.getAllByRole('alert')[0]!.textContent).toMatch(/date/i);
    expect(api.writes()).toEqual([]);
  });

  it("shows the server's message in the form and keeps what was typed", async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openBill(user, 'Electricity');
    await typeInto(user, /Amount paid/, '4380');
    api.failNextWrite({
      status: 400,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Some fields are invalid.',
        details: { paidOn: 'Date cannot be in the future' },
      },
    });
    await user.click(screen.getByRole('button', { name: 'Mark as paid' }));
    expect(await screen.findByText('Date cannot be in the future')).toBeTruthy();
    expect((screen.getByLabelText(/Amount paid/) as HTMLInputElement).value).toBe('4380');
    expect(screen.getByText('Electricity')).toBeTruthy();
  });

  it('shows a note and the current list when the bill was already paid elsewhere', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2), bill('b2', 'Water', 5)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openBill(user, 'Electricity');
    api.data[0]!.paid = { on: TODAY, amount: 4_500 }; // paid on another device meanwhile
    api.failNextWrite({
      status: 409,
      error: { code: 'CONFLICT', message: 'This bill is already paid.' },
    });
    await user.click(screen.getByRole('button', { name: 'Mark as paid' }));
    const note = await screen.findByText(
      /This bill is already paid\. The list is up to date now\./,
    );
    expect(note.getAttribute('role')).toBe('status');
    await waitFor(() => expect(screen.queryByText('Electricity')).toBeNull());
    expect(screen.getByText('Water')).toBeTruthy();
    expect(screen.queryByLabelText('Paid on')).toBeNull();
  });

  it('sends one payment even when the button is pressed twice quickly', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openBill(user, 'Electricity');
    const release = api.holdNextWrite();
    const button = screen.getByRole('button', { name: 'Mark as paid' });
    await user.click(button);
    await user.click(screen.getByRole('button', { name: 'Saving…' }));
    release();
    await waitFor(() => expect(screen.queryByText('Electricity')).toBeNull());
    expect(api.writes()).toHaveLength(1);
  });

  it('cancel closes the form without paying', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openBill(user, 'Electricity');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Paid on')).toBeNull();
    expect(payButton('Electricity')).toBeTruthy();
    expect(api.writes()).toEqual([]);
  });

  it('while one bill is being paid the other bills wait', async () => {
    fakeApi([bill('b1', 'Electricity', 2), bill('b2', 'Water', 1)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openBill(user, 'Electricity');
    expect(payButton('Water').disabled).toBe(true);
    expect(rowButton('Water').disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(payButton('Water').disabled).toBe(false);
  });
});

describe('BillsPage: a one-time bill', () => {
  it('is deleted on the bill itself, after asking; a recurring one is not', async () => {
    const api = fakeApi([{ ...bill('b1', 'Shop', 2), oneTime: true }, bill('b2', 'Water', 3)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openBill(user, 'Shop');
    await user.click(screen.getByRole('button', { name: 'Delete this bill' }));
    expect(api.writes()).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Delete Shop' }));
    await waitFor(() => expect(screen.queryByText('Shop')).toBeNull());
    expect(api.writes()[0]).toMatchObject({ method: 'DELETE', path: '/obligations/o-b1' });
    await openBill(user, 'Water');
    expect(screen.queryByRole('button', { name: 'Delete this bill' })).toBeNull();
  });
});

describe('BillsPage: actual amount and invoice reference', () => {
  it('saves them and shows the actual amount instead of the expected one', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2, 4_500)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openDetails(user, 'Electricity');
    await typeInto(user, /Actual amount/, '4,820');
    await typeInto(user, /Invoice reference/, 'INV-2026/118');
    await user.click(screen.getByRole('button', { name: 'Save details' }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0]).toMatchObject({
      method: 'PATCH',
      path: '/bills/b1',
      body: { actualAmountMinor: 482_000, invoiceRef: 'INV-2026/118' },
    });
    await waitFor(() => expect(screen.queryByLabelText(/Actual amount/)).toBeNull());
    const row = within(rowOf('Electricity'));
    expect(row.getByText('MKD 4,820')).toBeTruthy();
    expect(row.getByText('Invoice INV-2026/118')).toBeTruthy();
    expect(row.getByText('Actual amount (expected MKD 4,500)')).toBeTruthy();
  });

  it('starts empty and says what the expected amount is', async () => {
    fakeApi([bill('b1', 'Electricity', 2, 4_500)]);
    renderPage();
    await loaded();
    await openDetails(userEvent.setup(), 'Electricity');
    expect((screen.getByLabelText(/Actual amount/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Invoice reference/) as HTMLInputElement).value).toBe('');
    expect(screen.getByText(/Expected MKD 4,500/)).toBeTruthy();
  });

  it('starts with what was entered before, and empty boxes take it away again', async () => {
    const api = fakeApi([{ ...bill('b1', 'Electricity', 2), actual: 4_820, ref: 'INV-1' }]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openDetails(user, 'Electricity');
    expect((screen.getByLabelText(/Actual amount/) as HTMLInputElement).value).toBe('4820');
    expect((screen.getByLabelText(/Invoice reference/) as HTMLInputElement).value).toBe('INV-1');
    await typeInto(user, /Actual amount/, '');
    await typeInto(user, /Invoice reference/, '');
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0]!.body).toEqual({ actualAmountMinor: null, invoiceRef: null });
    await waitFor(() => expect(screen.queryByLabelText(/Actual amount/)).toBeNull());
    expect(within(rowOf('Electricity')).getByText('MKD 4,500')).toBeTruthy();
  });

  it('checks the amount before sending', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openDetails(user, 'Electricity');
    await typeInto(user, /Actual amount/, '12.3456');
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    expect(screen.getByRole('alert').textContent).toMatch(/digits only/);
    await typeInto(user, /Actual amount/, '0');
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    expect(screen.getByRole('alert').textContent).toMatch(/above 0/);
    expect(api.writes()).toEqual([]);
  });

  it('the payment form then starts with the actual amount', async () => {
    fakeApi([{ ...bill('b1', 'Electricity', 2, 4_500), actual: 4_820 }]);
    renderPage();
    await loaded();
    await openBill(userEvent.setup(), 'Electricity');
    expect((screen.getByLabelText(/Amount paid/) as HTMLInputElement).value).toBe('4820');
  });

  it('cancel closes the form without saving', async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openDetails(user, 'Electricity');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText(/Actual amount/)).toBeNull();
    expect(api.writes()).toEqual([]);
  });

  it("shows the server's message when saving fails", async () => {
    const api = fakeApi([bill('b1', 'Electricity', 2)]);
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await openDetails(user, 'Electricity');
    await typeInto(user, /Actual amount/, '5000');
    api.failNextWrite({
      status: 500,
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' },
    });
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    expect((await screen.findByRole('alert')).textContent).toContain('The server had a problem');
    expect((screen.getByLabelText(/Actual amount/) as HTMLInputElement).value).toBe('5000');
  });
});

describe('BillsPage: paying several bills', () => {
  const three = () => [
    bill('b1', 'Electricity', 3, 4_500),
    bill('b2', 'Water', 2, 800),
    bill('b3', 'Rent', 4, 20_000),
  ];

  it('shows how many are selected and what they come to', async () => {
    fakeApi(three());
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await paySeveral(user);
    expect(screen.queryByText(/selected/)).toBeNull();
    await user.click(screen.getByLabelText(/Select Electricity/));
    await user.click(screen.getByLabelText(/Select Water/));
    expect(screen.getByText(/2 selected/).closest('p')!.textContent).toContain('MKD 5,300');
  });

  it('pays all selected on one day, each for its own amount', async () => {
    const api = fakeApi(three());
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await paySeveral(user);
    await user.click(screen.getByLabelText(/Select Electricity/));
    await user.click(screen.getByLabelText(/Select Water/));
    await user.click(screen.getByRole('button', { name: 'Mark selected as paid' }));
    expect((screen.getByLabelText('Paid on') as HTMLInputElement).value).toBe(TODAY);
    await user.click(screen.getByRole('button', { name: 'Pay 2 bills' }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0]).toMatchObject({
      method: 'POST',
      path: '/bills/pay',
      body: { billIds: ['b1', 'b2'], paidOn: TODAY },
    });
    expect(api.writes()[0]!.body).not.toHaveProperty('amountMinor');
    await waitFor(() => expect(screen.queryByText('Electricity')).toBeNull());
    expect(screen.queryByText('Water')).toBeNull();
    expect(screen.getByText('Rent')).toBeTruthy();
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('sends the day that was chosen', async () => {
    const api = fakeApi(three());
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await paySeveral(user);
    await user.click(screen.getByLabelText(/Select Rent/));
    await user.click(screen.getByRole('button', { name: 'Mark selected as paid' }));
    const date = screen.getByLabelText('Paid on');
    await user.clear(date);
    await user.type(date, day(-1));
    await user.click(screen.getByRole('button', { name: 'Pay 1 bill' }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0]!.body).toEqual({ billIds: ['b3'], paidOn: day(-1) });
  });

  it('has no check boxes until several are wanted, and select all picks every bill', async () => {
    fakeApi(three());
    renderPage();
    await loaded();
    const user = userEvent.setup();
    expect(screen.queryByRole('checkbox')).toBeNull();
    await paySeveral(user);
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText(/3 selected/).closest('p')!.textContent).toMatch(/25,300/);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/selected/)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('cancel closes the day box and keeps the selection', async () => {
    const api = fakeApi(three());
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await paySeveral(user);
    await user.click(screen.getByLabelText(/Select Electricity/));
    await user.click(screen.getByRole('button', { name: 'Mark selected as paid' }));
    await user.click(screen.getAllByRole('button', { name: 'Cancel' }).at(-1)!);
    expect(screen.queryByLabelText('Paid on')).toBeNull();
    expect(screen.getByText(/1 selected/)).toBeTruthy();
    expect(api.writes()).toEqual([]);
  });

  it('while the day box is open the rows wait', async () => {
    fakeApi(three());
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await paySeveral(user);
    await user.click(screen.getByLabelText(/Select Electricity/));
    await user.click(screen.getByRole('button', { name: 'Mark selected as paid' }));
    expect(payButton('Water').disabled).toBe(true);
    expect((screen.getByLabelText(/Select Water/) as HTMLInputElement).disabled).toBe(true);
  });

  it('while a bill is being paid the bulk button waits', async () => {
    fakeApi(three());
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await paySeveral(user);
    await user.click(screen.getByLabelText(/Select Electricity/));
    await openBill(user, 'Water');
    expect(
      (screen.getByRole('button', { name: 'Mark selected as paid' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("shows the server's message and keeps the selection when paying fails", async () => {
    const api = fakeApi(three());
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await paySeveral(user);
    await user.click(screen.getByLabelText(/Select Electricity/));
    await user.click(screen.getByRole('button', { name: 'Mark selected as paid' }));
    api.failNextWrite({
      status: 400,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Some fields are invalid.',
        details: { paidOn: 'Date cannot be in the future' },
      },
    });
    await user.click(screen.getByRole('button', { name: 'Pay 1 bill' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Some fields are invalid.');
    expect(screen.getByText(/1 selected/)).toBeTruthy();
    expect(screen.getByText('Electricity')).toBeTruthy();
  });

  it('shows a note and the current list when one of the bills was paid elsewhere', async () => {
    const api = fakeApi(three());
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await paySeveral(user);
    await user.click(screen.getByLabelText(/Select Electricity/));
    await user.click(screen.getByLabelText(/Select Water/));
    await user.click(screen.getByRole('button', { name: 'Mark selected as paid' }));
    api.data[1]!.paid = { on: TODAY, amount: 800 };
    api.failNextWrite({
      status: 409,
      error: { code: 'CONFLICT', message: 'This bill is already paid.' },
    });
    await user.click(screen.getByRole('button', { name: 'Pay 2 bills' }));
    expect(await screen.findByText(/The list is up to date now\./)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Water')).toBeNull());
    expect(screen.getByText('Electricity')).toBeTruthy();
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('selects at most 50 at once', async () => {
    fakeApi(Array.from({ length: 51 }, (_, i) => bill(`b${i}`, `Bill ${i}`, 1, 100)));
    renderPage();
    await loaded();
    const user = userEvent.setup();
    await paySeveral(user);
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText(/50 selected/)).toBeTruthy();
    expect(screen.queryByText(/Select at most 50/)).toBeNull();
    await user.click(screen.getByLabelText(/Select Bill 50,/));
    expect(screen.getByText(/51 selected/)).toBeTruthy();
    expect(screen.getByText('Select at most 50 bills at once.')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Mark selected as paid' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

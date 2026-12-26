import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { routes } from '../../routes';
import { mockApi, session } from '../../testing/mock-api';
import { AuthProvider } from '../auth/AuthContext';

afterEach(() => {
  cleanup();
  resetLanguage();
});

const bill = {
  id: 'b1',
  obligationId: 'o1',
  obligationName: 'Phone',
  payee: 'Telekom',
  categoryId: 'c1',
  categoryName: 'Phone',
  period: '2026-12',
  dueDate: '2026-12-21',
  expectedAmountMinor: 400_000,
  actualAmountMinor: null,
  invoiceRef: null,
  amountMinor: 400_000,
  status: 'due',
  paidOn: null,
  transactionId: null,
};

const item = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  receivedAt: '2026-12-08T12:00:00.000Z',
  from: 'e-smetka@smetki.telekom.mk',
  name: 'Telekom',
  subject: 'Сметка',
  kind: 'invoice',
  sender: 'telekom',
  amountMinor: 452_000,
  foreign: null,
  dueDate: '2026-12-21',
  paidOn: null,
  reference: '100000000001',
  hasInterest: false,
  paidItems: [],
  suggestedBillIds: ['b1'],
  outcome: 'update_bill',
  plannedAmountMinor: null,
  canTrust: false,
  everyMonth: false,
  aiOffer: false,
  readByAi: false,
  ...over,
});

type Handlers = Parameters<typeof mockApi>[0];

function start(handlers: Handlers) {
  const api = mockApi({
    'POST /auth/refresh': { status: 200, body: session },
    ...handlers,
  });
  const router = createMemoryRouter(routes, { initialEntries: ['/inbox'] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return api;
}

const billsInbox = (tab: string, bills: unknown[]) => ({
  status: 200,
  body: { tab, bills, counts: { due: bills.length, overdue: 0, paid: 0 } },
});

describe('Review inbox', () => {
  it('shows the card with what will happen and confirms it', async () => {
    setLanguage('en');
    let items: unknown[] = [item()];
    const handlers: Handlers = {
      'GET /inbox': () => ({
        status: 200,
        body: { items, trustedSenders: [] },
      }),
      'POST /inbox/e1/confirm': () => {
        items = [];
        return { status: 200, body: { items, trustedSenders: [] } };
      },
    };
    const today = new Date();
    const asOf = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0'),
    ].join('-');
    handlers[`GET /bills/inbox?tab=due&asOf=${asOf}`] = billsInbox('due', [bill]);
    handlers[`GET /bills/inbox?tab=overdue&asOf=${asOf}`] = billsInbox('overdue', []);
    const api = start(handlers);

    expect(await screen.findByText(/Set the real amount on: Phone/)).toBeTruthy();
    expect(screen.getByText(/Paste a bill or payment email below/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(screen.getByText('Nothing to review.')).toBeTruthy());
    const [, init] = api.calls('POST /inbox/e1/confirm')[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({ billIds: ['b1'] });
  });

  it('lets the person pick another bill with Fix, and ignore an email', async () => {
    setLanguage('en');
    let items: unknown[] = [item({ suggestedBillIds: [], outcome: 'review' })];
    const asOf = (() => {
      const d = new Date();
      return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, '0'),
        String(d.getDate()).padStart(2, '0'),
      ].join('-');
    })();
    const api = start({
      'GET /inbox': () => ({ status: 200, body: { items, trustedSenders: [] } }),
      [`GET /bills/inbox?tab=due&asOf=${asOf}`]: billsInbox('due', [bill]),
      [`GET /bills/inbox?tab=overdue&asOf=${asOf}`]: billsInbox('overdue', []),
      'POST /inbox/e1/ignore': () => {
        items = [];
        return { status: 200, body: { items, trustedSenders: [] } };
      },
    });

    expect(await screen.findByText(/No bill matches yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Fix' }));
    await userEvent.click(screen.getByRole('radio'));
    expect((screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ignore' }));
    await waitFor(() => expect(screen.getByText('Nothing to review.')).toBeTruthy());
    expect(api.calls('POST /inbox/e1/ignore')).toHaveLength(1);
  });

  it('offers to apply a trusted sender automatically, and lists trusted senders to stop', async () => {
    setLanguage('en');
    let items: unknown[] = [item({ canTrust: true })];
    let trusted: string[] = [];
    const asOf = (() => {
      const d = new Date();
      return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, '0'),
        String(d.getDate()).padStart(2, '0'),
      ].join('-');
    })();
    const api = start({
      'GET /inbox': () => ({
        status: 200,
        body: { items, trustedSenders: trusted },
      }),
      [`GET /bills/inbox?tab=due&asOf=${asOf}`]: billsInbox('due', [bill]),
      [`GET /bills/inbox?tab=overdue&asOf=${asOf}`]: billsInbox('overdue', []),
      'POST /inbox/e1/confirm': () => {
        items = [];
        trusted = ['e-smetka@smetki.telekom.mk'];
        return { status: 200, body: {} };
      },
      'POST /inbox/untrust': () => {
        trusted = [];
        return { status: 200, body: {} };
      },
    });

    await userEvent.click(
      await screen.findByLabelText(/Apply emails from this sender automatically/),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    const [, init] = api.calls('POST /inbox/e1/confirm')[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({ billIds: ['b1'], trustSender: true });

    expect(await screen.findByText('e-smetka@smetki.telekom.mk')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(screen.queryByText('Trusted senders')).toBeNull());
    expect(JSON.parse(String(api.calls('POST /inbox/untrust')[0]![1]?.body))).toEqual({
      from: 'e-smetka@smetki.telekom.mk',
    });
  });

  describe('an invoice nobody planned', () => {
    const start2 = (over: Record<string, unknown>, bills: unknown[] = [bill]) => {
      let items: unknown[] = [item({ suggestedBillIds: [], outcome: 'new_bill', ...over })];
      const d = new Date();
      const asOf = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return start({
        'GET /inbox': () => ({ status: 200, body: { items, trustedSenders: [] } }),
        [`GET /bills/inbox?tab=due&asOf=${asOf}`]: billsInbox('due', bills),
        [`GET /bills/inbox?tab=overdue&asOf=${asOf}`]: billsInbox('overdue', []),
        'POST /inbox/e1/confirm': () => {
          items = [];
          return { status: 200, body: {} };
        },
      });
    };
    const sent = (api: ReturnType<typeof start>) =>
      JSON.parse(String(api.calls('POST /inbox/e1/confirm')[0]![1]?.body));

    it('is added to the plan without asking which bill it is', async () => {
      setLanguage('en');
      const api = start2({ name: 'EVN', dueDate: '2099-01-08' }, []);
      expect(await screen.findByText(/^EVN, .*4,520.*, due Jan 8, 2099$/)).toBeTruthy();
      expect(screen.getByText('New planned bill for January 2099. Not paid yet.')).toBeTruthy();
      expect(screen.queryByText(/Which bill/)).toBeNull();
      expect(screen.queryByText(/already planned/)).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Add to plan' }));
      expect(await screen.findByText('Nothing to review.')).toBeTruthy();
      expect(sent(api)).toEqual({ billIds: [], everyMonth: false });
    });

    it('says whether it comes every month, and can trust the sender from the first card', async () => {
      setLanguage('en');
      const api = start2({ everyMonth: true, canTrust: true });
      const monthly = await screen.findByRole('switch', { name: 'Comes every month' });
      expect(monthly.getAttribute('aria-checked')).toBe('true');
      await userEvent.click(monthly);
      await userEvent.click(screen.getByLabelText(/Apply emails from this sender automatically/));
      await userEvent.click(screen.getByRole('button', { name: 'Add to plan' }));
      expect(await screen.findByText('Nothing to review.')).toBeTruthy();
      expect(sent(api)).toEqual({ billIds: [], trustSender: true, everyMonth: false });
    });

    it('asks only for a missing due date', async () => {
      setLanguage('en');
      const api = start2({ dueDate: null });
      await userEvent.click(await screen.findByRole('button', { name: 'Add to plan' }));
      expect(screen.getByRole('alert').textContent).toBe('Choose the due date.');
      expect(api.calls('POST /inbox/e1/confirm')).toHaveLength(0);
      await userEvent.type(screen.getByLabelText(/When is it due/), '2027-01-08');
      expect(screen.queryByRole('alert')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Add to plan' }));
      expect(await screen.findByText('Nothing to review.')).toBeTruthy();
      expect(sent(api)).toEqual({ billIds: [], dueDate: '2027-01-08', everyMonth: false });
    });

    it('can still belong to a planned bill, and back', async () => {
      setLanguage('en');
      const api = start2({});
      const other = { name: 'Belongs to a bill I already planned' };
      await userEvent.click(await screen.findByRole('button', other));
      await userEvent.click(screen.getByRole('button', { name: 'It is a new bill' }));
      expect(screen.getByRole('button', { name: 'Add to plan' })).toBeTruthy();
      await userEvent.click(screen.getByRole('button', other));
      await userEvent.click(screen.getByRole('radio'));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(await screen.findByText('Nothing to review.')).toBeTruthy();
      expect(sent(api)).toEqual({ billIds: ['b1'] });
    });
  });

  it('lists what was added automatically, and undoes it', async () => {
    setLanguage('en');
    let automatic: unknown[] = [
      { id: 'e9', name: 'EVN', amountMinor: 369_500, did: 'planned', day: '2099-01-08' },
      { id: 'e8', name: 'Telekom', amountMinor: 149_900, did: 'paid', day: '2099-01-02' },
    ];
    const d = new Date();
    const asOf = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let refuse = true;
    const api = start({
      'GET /inbox': () => ({ status: 200, body: { items: [], automatic, trustedSenders: [] } }),
      [`GET /bills/inbox?tab=due&asOf=${asOf}`]: billsInbox('due', []),
      [`GET /bills/inbox?tab=overdue&asOf=${asOf}`]: billsInbox('overdue', []),
      'POST /inbox/e9/undo': () => {
        if (refuse) {
          return { status: 409, body: { error: { code: 'CONFLICT', message: 'Paid.' } } };
        }
        automatic = automatic.slice(1);
        return { status: 200, body: {} };
      },
    });
    expect(await screen.findByText('Planned for Jan 8, 2099')).toBeTruthy();
    expect(screen.getByText('Marked as paid on Jan 2, 2099')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Undo EVN' }));
    expect(await screen.findByText(/undo the payment first/)).toBeTruthy();
    refuse = false;
    await userEvent.click(screen.getByRole('button', { name: 'Undo EVN' }));
    await waitFor(() => expect(screen.queryByText('Planned for Jan 8, 2099')).toBeNull());
    expect(api.calls('POST /inbox/e9/undo')).toHaveLength(2);
  });

  describe('a receipt in another currency', () => {
    const open2 = (over: Record<string, unknown>, more: Parameters<typeof start>[0] = {}) => {
      let items: unknown[] = [
        item({
          kind: 'payment',
          name: 'Anthropic',
          outcome: 'add_expense',
          suggestedBillIds: [],
          reference: null,
          dueDate: null,
          paidOn: '2026-12-25',
          amountMinor: 114_989,
          foreign: { currency: 'USD', amountMinor: 2_000, rate: 57.4946, rateDay: '2026-12-25' },
          ...over,
        }),
      ];
      const d = new Date();
      const asOf = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return start({
        'GET /inbox': () => ({ status: 200, body: { items, trustedSenders: [] } }),
        [`GET /bills/inbox?tab=due&asOf=${asOf}`]: billsInbox('due', []),
        [`GET /bills/inbox?tab=overdue&asOf=${asOf}`]: billsInbox('overdue', []),
        'POST /inbox/e1/confirm': () => {
          items = [];
          return { status: 200, body: {} };
        },
        ...more,
      });
    };
    const sent = (api: ReturnType<typeof start>) =>
      JSON.parse(String(api.calls('POST /inbox/e1/confirm')[0]![1]?.body));

    it('shows the converted amount with its rate, which can be corrected', async () => {
      setLanguage('en');
      const api = open2({});
      expect(await screen.findByText(/^Anthropic, .*1,149\.89, paid Dec 25$/)).toBeTruthy();
      expect(
        screen.getByText(/^USD\s20\.00 at 57\.4946, National Bank rate for Dec 25/),
      ).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Change amount' }));
      const box = screen.getByLabelText(/^Amount in/);
      expect((box as HTMLInputElement).value).toBe('1149.89');
      await userEvent.clear(box);
      await userEvent.type(box, '1170');
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(await screen.findByText('Nothing to review.')).toBeTruthy();
      expect(sent(api)).toEqual({ billIds: [], amountMinor: 117_000 });
    });

    it('asks which day it is when the date could be two', async () => {
      setLanguage('en');
      const api = open2({ paidOn: null, dayOptions: ['2026-01-08', '2026-08-01'] });
      expect(await screen.findByText('Which day is 01/08/2026?')).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(screen.getByRole('alert').textContent).toBe('Choose the day.');
      await userEvent.click(screen.getByRole('button', { name: 'August 1' }));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(await screen.findByText('Nothing to review.')).toBeTruthy();
      expect(sent(api)).toEqual({ billIds: [], paidOn: '2026-08-01' });
    });

    it('takes the amount and day of an email it could not read from the person', async () => {
      setLanguage('en');
      const api = open2({
        kind: 'invoice',
        outcome: 'new_bill',
        everyMonth: false,
        paidOn: null,
        amountMinor: null,
        foreign: null,
      });
      expect(await screen.findByText('We could not read this email from Anthropic.')).toBeTruthy();
      await userEvent.type(screen.getByLabelText(/How much is it in/), '1200');
      await userEvent.type(screen.getByLabelText('When is it due?'), '2027-01-08');
      await userEvent.click(screen.getByRole('button', { name: 'Add to plan' }));
      expect(await screen.findByText('Nothing to review.')).toBeTruthy();
      expect(sent(api)).toEqual({
        billIds: [],
        amountMinor: 120_000,
        dueDate: '2027-01-08',
        everyMonth: false,
      });
    });

    const cannotRead = {
      kind: 'invoice',
      outcome: 'new_bill',
      name: 'Prad',
      paidOn: null,
      amountMinor: null,
      foreign: null,
      aiOffer: true,
    };

    it('asks for consent once, then lets AI read the email', async () => {
      setLanguage('en');
      const on = { ...session.user, aiEmailBills: true };
      const api = open2(cannotRead, {
        'PUT /me/ai-email-bills': { status: 200, body: on },
        'POST /inbox/e1/read-with-ai': { status: 200, body: { result: 'nothing' } },
      });
      // The choice comes before any field.
      await userEvent.click(await screen.findByRole('button', { name: 'Read it with AI' }));
      expect(screen.queryByLabelText(/How much is it in/)).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Let AI read bills we cannot?' })).toBeTruthy();
      expect(screen.getByText(/goes to Anthropic/)).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(api.calls('PUT /me/ai-email-bills')).toHaveLength(0);

      await userEvent.click(screen.getByRole('button', { name: 'Read it with AI' }));
      await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
      expect(await screen.findByText(/AI could not find a bill/)).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Read it with AI' }));
      await waitFor(() => expect(api.calls('POST /inbox/e1/read-with-ai')).toHaveLength(2));
      expect(api.calls('PUT /me/ai-email-bills')).toHaveLength(1);
    });

    it('can be typed in instead', async () => {
      setLanguage('en');
      open2(cannotRead);
      await userEvent.click(await screen.findByRole('button', { name: 'Type it in' }));
      expect(screen.getByLabelText(/How much is it in/)).toBeTruthy();
      expect(screen.getByLabelText('When is it due?')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Add to plan' })).toBeTruthy();
    });

    it('marks what AI read, and lets the amount and date be corrected', async () => {
      setLanguage('en');
      const api = open2({
        ...cannotRead,
        amountMinor: 117_025,
        dueDate: '2027-01-08',
        everyMonth: true,
        aiOffer: false,
        readByAi: true,
      });
      expect(await screen.findByText('Read by AI. Check it.')).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Change amount or date' }));
      const amount = screen.getByLabelText(/^Amount in/);
      await userEvent.clear(amount);
      await userEvent.type(amount, '1180');
      const day = screen.getByLabelText('When is it due?') as HTMLInputElement;
      expect(day.value).toBe('2027-01-08');
      await userEvent.clear(day);
      await userEvent.type(day, '2027-01-18');
      await userEvent.click(screen.getByRole('button', { name: 'Add to plan' }));
      expect(await screen.findByText('Nothing to review.')).toBeTruthy();
      expect(sent(api)).toEqual({
        billIds: [],
        amountMinor: 118_000,
        dueDate: '2027-01-18',
        everyMonth: true,
      });
    });

    it('asks for the amount when there is no rate', async () => {
      setLanguage('en');
      const api = open2({
        amountMinor: null,
        foreign: { currency: 'USD', amountMinor: 2_000, rate: null, rateDay: null },
      });
      expect(await screen.findByText(/^Anthropic, USD\s20\.00, paid Dec 25$/)).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(screen.getByRole('alert').textContent).toBe('Enter the amount.');
      expect(api.calls('POST /inbox/e1/confirm')).toHaveLength(0);
      await userEvent.type(screen.getByLabelText(/How much is it in/), '1160');
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(await screen.findByText('Nothing to review.')).toBeTruthy();
      expect(sent(api)).toEqual({ billIds: [], amountMinor: 116_000 });
    });
  });

  describe('forwarding', () => {
    const address = 'bills-abc12345@bills.example.com';
    const now = new Date();
    const asOf = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-');
    const inboxWith = (over: Record<string, unknown> = {}) => ({
      items: [],
      trustedSenders: [],
      address,
      forwardingInUse: false,
      confirmation: null,
      ...over,
    });
    const open = (body: () => unknown, extra: Handlers = {}) =>
      start({
        'GET /inbox': () => ({ status: 200, body: body() }),
        [`GET /bills/inbox?tab=due&asOf=${asOf}`]: billsInbox('due', [bill]),
        [`GET /bills/inbox?tab=overdue&asOf=${asOf}`]: billsInbox('overdue', []),
        ...extra,
      });

    it('shows the address, copies it and opens the steps for one provider at a time', async () => {
      setLanguage('en');
      const user = userEvent.setup();
      open(() => inboxWith());
      await user.click(await screen.findByRole('button', { name: 'Copy address' }));
      expect(await navigator.clipboard.readText()).toBe(address);
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(screen.queryByText('Nothing to review.')).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Gmail' }));
      expect(screen.getByText(/Gmail sends a code/)).toBeTruthy();
      await user.click(screen.getByRole('button', { name: 'Yahoo' }));
      expect(screen.queryByText(/Gmail sends a code/)).toBeNull();
      expect(screen.getByText(/paid plan/)).toBeTruthy();
    });

    it("puts the provider's code first, and away when done", async () => {
      setLanguage('en');
      let confirmation: unknown = { id: 'c1', provider: 'Gmail', code: '123456789', link: null };
      const api = open(() => inboxWith({ confirmation }), {
        'POST /inbox/c1/ignore': () => {
          confirmation = null;
          return { status: 200, body: {} };
        },
      });
      expect(await screen.findByText('123 456 789')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Copy address' })).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(await screen.findByRole('button', { name: 'Copy address' })).toBeTruthy();
      expect(api.calls('POST /inbox/c1/ignore')).toHaveLength(1);
    });

    it('offers the page of a provider that sends a link', async () => {
      setLanguage('en');
      const link = 'https://mail.provider.test/verify?x=1';
      open(() =>
        inboxWith({ confirmation: { id: 'c1', provider: 'provider.test', code: null, link } }),
      );
      const page = await screen.findByRole('link', { name: 'Confirm at provider.test' });
      expect(page.getAttribute('href')).toBe(link);
      expect(page.getAttribute('rel')).toContain('noopener');
    });

    it('is one line below the bills once it works, and can give a new address', async () => {
      setLanguage('en');
      let current = address;
      const api = open(
        () => inboxWith({ items: [item()], forwardingInUse: true, address: current }),
        {
          'POST /inbox/address/new': () => {
            current = 'bills-new00001@bills.example.com';
            return { status: 200, body: {} };
          },
        },
      );
      expect(await screen.findByText('On. Forwarded bills show up here.')).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Address and steps' }));
      await userEvent.click(screen.getByRole('button', { name: 'Get a new address' }));
      expect(api.calls('POST /inbox/address/new')).toHaveLength(0);
      await userEvent.click(screen.getByRole('button', { name: 'New address' }));
      expect(await screen.findByText(/bills-new00001/)).toBeTruthy();
      expect(api.calls('POST /inbox/address/new')).toHaveLength(1);
    });
  });
});

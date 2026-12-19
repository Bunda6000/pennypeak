import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { routes } from '../../routes';
import { mockApi, session } from '../../testing/mock-api';
import { AuthProvider } from '../auth/AuthContext';

afterEach(() => {
  cleanup();
  resetLanguage();
  vi.unstubAllGlobals();
});

type Handlers = Parameters<typeof mockApi>[0];

const connection = (over: Record<string, unknown> = {}) => ({
  provider: 'outlook',
  email: 'me@outlook.com',
  status: 'active',
  lastSyncedAt: '2026-12-19T05:30:00.000Z',
  connectedAt: '2026-12-18T10:00:00.000Z',
  ...over,
});

function start(mailbox: unknown, extra: Handlers = {}, entry = '/inbox') {
  const today = new Date();
  const asOf = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-');
  const empty = {
    status: 200,
    body: { tab: 'due', bills: [], counts: { due: 0, overdue: 0, paid: 0 } },
  };
  const api = mockApi({
    'POST /auth/refresh': { status: 200, body: session },
    'GET /inbox': { status: 200, body: { items: [], trustedSenders: [] } },
    [`GET /bills/inbox?tab=due&asOf=${asOf}`]: empty,
    [`GET /bills/inbox?tab=overdue&asOf=${asOf}`]: empty,
    'GET /mailbox': { status: 200, body: mailbox },
    ...extra,
  });
  const router = createMemoryRouter(routes, { initialEntries: [entry] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return api;
}

describe('Mailbox connection', () => {
  it('offers to connect Outlook and sends the person to the provider', async () => {
    setLanguage('en');
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const api = start(
      { available: ['outlook'], connection: null },
      {
        'POST /mailbox/outlook/start?days=90': {
          status: 200,
          body: { url: 'https://login.example/authorize' },
        },
      },
    );
    expect(await screen.findByText('Connect your mailbox')).toBeTruthy();
    await userEvent.click(screen.getByLabelText('3 months'));
    await userEvent.click(screen.getByRole('button', { name: 'Connect Outlook' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://login.example/authorize'));
    expect(api.calls('POST /mailbox/outlook/start?days=90')).toHaveLength(1);
  });

  it('offers Gmail next to Outlook', async () => {
    setLanguage('en');
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    start(
      { available: ['outlook', 'gmail'], connection: null },
      {
        'POST /mailbox/gmail/start?days=30': {
          status: 200,
          body: { url: 'https://accounts.example/g' },
        },
      },
    );
    expect(await screen.findByRole('button', { name: 'Connect Outlook' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Connect Gmail' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.example/g'));
  });

  it('shows nothing while the server has no mailbox provider set up', async () => {
    setLanguage('en');
    start({ available: [], connection: null });
    expect(await screen.findByText('Nothing to review.')).toBeTruthy();
    expect(screen.queryByText('Connect your mailbox')).toBeNull();
  });

  it('shows the connected mailbox, checks now and pauses', async () => {
    setLanguage('en');
    let status = 'active';
    const api = start(
      { available: ['outlook'], connection: connection() },
      {
        'POST /mailbox/sync': { status: 200, body: { added: 2 } },
        'PATCH /mailbox': () => {
          status = 'paused';
          return {
            status: 200,
            body: { available: ['outlook'], connection: connection({ status }) },
          };
        },
      },
    );
    expect(await screen.findByText('Connected: me@outlook.com')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Checked. New bill emails: 2.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeTruthy();
    expect(JSON.parse(String(api.calls('PATCH /mailbox')[0]![1]?.body))).toEqual({
      status: 'paused',
    });
  });

  it('asks the person to connect again when access expired', async () => {
    setLanguage('en');
    start({ available: ['outlook'], connection: connection({ status: 'expired' }) });
    expect(await screen.findByText(/Access expired/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
  });

  it('disconnects, optionally removing the emails waiting for review', async () => {
    setLanguage('en');
    const api = start(
      { available: ['outlook'], connection: connection() },
      { 'DELETE /mailbox': { status: 200, body: { available: ['outlook'], connection: null } } },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    await userEvent.click(screen.getByLabelText('Also remove emails still waiting for review'));
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Connect your mailbox')).toBeTruthy();
    expect(JSON.parse(String(api.calls('DELETE /mailbox')[0]![1]?.body))).toEqual({ purge: true });
  });

  it('says so when the provider sent the person back', async () => {
    setLanguage('en');
    start({ available: ['outlook'], connection: connection() }, {}, '/inbox?mailbox=connected');
    expect(
      await screen.findByText('Mailbox connected. New bill emails will show up here.'),
    ).toBeTruthy();
  });
});

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localDay } from '../../format';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { routes } from '../../routes';
import { mockApi, session } from '../../testing/mock-api';
import { AuthProvider } from '../auth/AuthContext';

const receipt = vi.hoisted(() => ({ text: '' }));
vi.mock('./readPdf', () => ({ readPdf: vi.fn(async () => receipt.text) }));

beforeEach(() => {
  localStorage.clear();
  setLanguage('en');
});
afterEach(() => {
  cleanup();
  resetLanguage();
  vi.unstubAllGlobals();
});

const me = { ...session, user: { ...session.user, currency: 'MKD', country: 'MK' } };
const rule = { key: 'migros market', type: 'expense', categoryId: 'c1', hits: 3 };
const rates = (day: string) => ({
  [`GET /rates?day=${day}`]: {
    status: 200,
    body: { day: '2026-12-25', worth: { MKD: 1, TRY: 1.33551, USD: 57.4946 } },
  },
});

async function scan(text: string, extra: Parameters<typeof mockApi>[0], rules: unknown[] = []) {
  receipt.text = text;
  const api = mockApi({
    'POST /auth/refresh': { status: 200, body: me },
    'GET /categories': {
      status: 200,
      body: {
        groups: [
          {
            id: 'g1',
            name: 'Food',
            categories: [{ id: 'c1', name: 'Groceries', archived: false }],
          },
        ],
      },
    },
    'GET /smart-import/rules': { status: 200, body: { rules } },
    'POST /smart-import/commit': { status: 200, body: {} },
    ...extra,
  });
  const router = createMemoryRouter(routes, { initialEntries: ['/bills/scan'] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  await upload();
  return {
    saved: async () => {
      await router.navigate('/');
      await waitFor(() => expect(api.calls('POST /smart-import/commit').length).toBe(1));
      return JSON.parse(String(api.calls('POST /smart-import/commit')[0]![1]?.body)).expenses[0];
    },
  };
}
const upload = async () =>
  userEvent.upload(
    await screen.findByTestId('bill-gallery'),
    new File(['%PDF-1.4'], 'r.pdf', { type: 'application/pdf' }),
  );
const save = () => userEvent.click(screen.getByRole('button', { name: /^Save/ }));
const total = () => screen.getByLabelText('Total') as HTMLInputElement;

describe('Scan a receipt from abroad', () => {
  it('converts it at the rate of its day, and says so before saving', async () => {
    const { saved } = await scan(
      'Migros Market\n25.12.2025\nTOPLAM 842,00 TL',
      rates('2025-12-25'),
      [rule],
    );
    expect(await screen.findByText(/^TRY\s842\.00 at 1\.33551, rate for Dec 25/)).toBeTruthy();
    expect(screen.getByText(/1,124\.50/)).toBeTruthy();
    await save();
    expect(await saved()).toMatchObject({
      amountMinor: 112_450,
      occurredOn: '2025-12-25',
      note: expect.stringMatching(/^Migros Market · TRY\s842\.00$/),
    });
  });

  it('changes the currency when none is printed, and suggests it for the next one', async () => {
    await scan('Migros Market\n25.12.2025\nTOPLAM 842,08', rates('2025-12-25'));
    const currency = await screen.findByLabelText('Currency on the receipt');
    expect(currency.textContent).toContain('MKD');
    await userEvent.click(currency);
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search currencies' }),
      'try{Enter}',
    );
    expect(await screen.findByText(/1,124\.61/)).toBeTruthy();
    // Read as denars the cents looked like a smudge; as liras they are not.
    expect(total().value).toBe('842,08');
    await userEvent.click(screen.getByRole('button', { name: 'Start over' }));
    await upload();
    expect((await screen.findByLabelText('Currency on the receipt')).textContent).toContain('TRY');
  });

  it('opens the currency list from “Not TRY?”', async () => {
    await scan('Migros Market\n25.12.2025\nTOPLAM 842,00 TL', rates('2025-12-25'), [rule]);
    await userEvent.click(await screen.findByRole('button', { name: 'Not TRY? Change currency' }));
    await userEvent.click(screen.getByRole('option', { name: /^MKD/ }));
    expect(screen.queryByText(/rate for/)).toBeNull();
    expect(total().value).toBe('842');
  });

  it('asks for the amount when there is no rate', async () => {
    const down = { 'GET /rates?day=2025-12-25': { status: 404, body: {} } };
    const { saved } = await scan('Migros Market\n25.12.2025\nTOPLAM 842,00 TL', down, [rule]);
    const own = await screen.findByLabelText('Amount in MKD');
    await save();
    expect(screen.getByRole('alert').textContent).toBe('Enter the amount.');
    await userEvent.type(own, '1120');
    await save();
    expect(await saved()).toMatchObject({ amountMinor: 112_000 });
  });

  it('asks which day it is when the date could be two', async () => {
    const { saved } = await scan(
      'Corner Shop\n01/08/2025\nTOTAL $20.00',
      { ...rates(localDay()), ...rates('2025-01-08') },
      [{ ...rule, key: 'corner shop' }],
    );
    expect(await screen.findByText('Which day is 01/08/2025?')).toBeTruthy();
    expect(screen.queryByLabelText('Date')).toBeNull();
    await screen.findByText(/1,149\.89/);
    await save();
    expect(screen.getByRole('alert').textContent).toBe('Choose the day.');
    await userEvent.click(screen.getByRole('button', { name: 'January 8' }));
    await screen.findByText(/1,149\.89/);
    await save();
    expect(await saved()).toMatchObject({ occurredOn: '2025-01-08', amountMinor: 114_989 });
  });
});

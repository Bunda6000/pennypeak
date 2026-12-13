import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { routes } from '../../routes';
import { mockApi, session } from '../../testing/mock-api';
import { AuthProvider } from '../auth/AuthContext';

// A receipt the reader cannot finish: a shop name, but no total and no date.
vi.mock('./readPdf', () => ({ readPdf: vi.fn(async () => 'Vero DOOEL Skopje\nhvala vi\nkasa 4') }));

afterEach(() => {
  cleanup();
  resetLanguage();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const categories = {
  groups: [
    { id: 'g1', name: 'Food', categories: [{ id: 'c1', name: 'Groceries', archived: false }] },
  ],
};

async function scan(bill: unknown, aiAvailable = true) {
  setLanguage('en');
  const api = mockApi({
    'POST /auth/refresh': { status: 200, body: session },
    'GET /categories': { status: 200, body: categories },
    'GET /smart-import/rules': { status: 200, body: { rules: [] } },
    'GET /smart-import/ai-status': { status: 200, body: { available: aiAvailable } },
    'POST /smart-import/bill': { status: 200, body: bill },
  });
  const router = createMemoryRouter(routes, { initialEntries: ['/bills/scan'] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  const input = (await screen.findByTestId('bill-gallery')) as HTMLInputElement;
  await userEvent.upload(input, new File(['%PDF-1.4'], 'receipt.pdf', { type: 'application/pdf' }));
  return api;
}

const answer = {
  available: true,
  failed: false,
  limitReached: false,
  left: 2,
  limit: 3,
  guess: { merchant: null, total: 1240.5, date: '2026-12-11' },
};

describe('Scan a bill: AI help with unclear receipts', () => {
  it('fills the empty fields as blue suggestions and says how many checks are left', async () => {
    localStorage.setItem('pp.aiBill', 'on');
    const api = await scan(answer);
    expect(await screen.findByText('AI checks left today: 2')).toBeTruthy();
    const total = screen.getByLabelText('Total') as HTMLInputElement;
    expect(total.value).toBe('1240,5');
    expect(total.getAttribute('data-tone')).toBe('suggested');
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-12-11');
    expect(screen.getByText(/Suggested by AI from the receipt text/)).toBeTruthy();
    // What was sent is the receipt text and the person's own day, nothing else.
    const body = JSON.parse(String(api.calls('POST /smart-import/bill')[0]![1]?.body));
    expect(Object.keys(body).sort()).toEqual(['day', 'text']);

    // Typing over a suggestion makes it the person's own answer.
    await userEvent.clear(total);
    await userEvent.type(total, '1300');
    expect(total.getAttribute('data-tone')).toBe('set');
  });

  it('asks once before the first use, and sends nothing on "Not now"', async () => {
    const api = await scan(answer);
    expect(await screen.findByRole('dialog', { name: /Let AI help/ })).toBeTruthy();
    expect((screen.getByLabelText('Total') as HTMLInputElement).getAttribute('data-tone')).toBe(
      'empty',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem('pp.aiBill')).toBe('off');
    expect(api.calls('POST /smart-import/bill')).toHaveLength(0);
  });

  it('turns on from the first-time sheet and then asks', async () => {
    const api = await scan(answer);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(localStorage.getItem('pp.aiBill')).toBe('on');
    await waitFor(() => expect(api.calls('POST /smart-import/bill')).toHaveLength(1));
    expect(await screen.findByText('AI checks left today: 2')).toBeTruthy();
  });

  it('stays quiet and untouched when the AI is not offered', async () => {
    localStorage.setItem('pp.aiBill', 'on');
    const api = await scan(answer, false);
    await screen.findByLabelText('Total');
    expect(api.calls('POST /smart-import/bill')).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((screen.getByLabelText('Total') as HTMLInputElement).getAttribute('data-tone')).toBe(
      'empty',
    );
  });

  it('explains the daily limit and leaves the fields to fill by hand', async () => {
    localStorage.setItem('pp.aiBill', 'on');
    await scan({ ...answer, limitReached: true, left: 0, guess: null });
    expect(await screen.findByText(/used your 3 AI checks for today/)).toBeTruthy();
    expect((screen.getByLabelText('Total') as HTMLInputElement).getAttribute('data-tone')).toBe(
      'empty',
    );
  });
});

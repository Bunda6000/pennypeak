import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { routes } from '../../routes';
import { mockApi, session } from '../../testing/mock-api';
import { AuthProvider } from '../auth/AuthContext';

vi.mock('./readPdf', () => ({
  readPdf: vi.fn(async () =>
    [
      'Makedonski Telekom',
      'Број на сметка: 100000000001',
      'Рок за плаќање: 21.12.2026',
      'Износ: 4520 ден.',
    ].join('\n'),
  ),
}));

afterEach(() => {
  cleanup();
  resetLanguage();
  vi.unstubAllGlobals();
});

describe('Scan a bill or invoice: PDF', () => {
  it('reads a PDF invoice and saves the expense with the invoice number in its note', async () => {
    setLanguage('en');
    const api = mockApi({
      'POST /auth/refresh': { status: 200, body: session },
      'GET /categories': {
        status: 200,
        body: {
          groups: [
            {
              id: 'g1',
              name: 'Home',
              categories: [{ id: 'c1', name: 'Phone', archived: false }],
            },
          ],
        },
      },
      'GET /smart-import/rules': { status: 200, body: { rules: [] } },
      'POST /smart-import/commit': {
        status: 200,
        body: { expensesAdded: 1, incomeAdded: 0, duplicatesSkipped: 0, rulesSaved: 0 },
      },
    });
    const router = createMemoryRouter(routes, { initialEntries: ['/bills/scan'] });
    render(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
    );

    const input = (await screen.findByTestId('bill-gallery')) as HTMLInputElement;
    expect(input.accept).toContain('application/pdf');
    await userEvent.upload(
      input,
      new File(['%PDF-1.4'], 'invoice.pdf', { type: 'application/pdf' }),
    );

    expect(await screen.findByText(/File: invoice\.pdf/)).toBeTruthy();
    expect(screen.getByText(/Invoice number 100000000001/)).toBeTruthy();
    expect((screen.getByLabelText('Total') as HTMLInputElement).value).toBe('4520');

    await userEvent.click(screen.getByLabelText(/which category/i));
    await userEvent.click(screen.getByRole('option', { name: 'Phone' }));
    await userEvent.click(screen.getByRole('button', { name: /save/i }));
    // The expense is sent a few seconds after the tap, so it can be taken back; leaving sends it.
    expect(await screen.findByText(/^Saved ·/)).toBeTruthy();
    expect(api.calls('POST /smart-import/commit')).toHaveLength(0);
    await router.navigate('/');
    await waitFor(() => expect(api.calls('POST /smart-import/commit')).toHaveLength(1));
    const body = JSON.parse(String(api.calls('POST /smart-import/commit')[0]![1]?.body));
    expect(body.expenses[0]).toMatchObject({ categoryId: 'c1', amountMinor: 452_000 });
    expect(body.expenses[0].note).toContain('100000000001');
  });
});

const categories = {
  groups: [{ id: 'g1', name: 'Home', categories: [{ id: 'c1', name: 'Phone', archived: false }] }],
};
const known = {
  rules: [{ key: 'makedonski telekom', type: 'expense', categoryId: 'c1', hits: 3 }],
};

function renderScan(extra: Parameters<typeof mockApi>[0] = {}) {
  const api = mockApi({
    'POST /auth/refresh': { status: 200, body: session },
    'GET /categories': { status: 200, body: categories },
    'GET /smart-import/rules': { status: 200, body: known },
    'POST /smart-import/commit': {
      status: 200,
      body: { expensesAdded: 1, incomeAdded: 0, duplicatesSkipped: 0, rulesSaved: 0 },
    },
    ...extra,
  });
  const router = createMemoryRouter(routes, { initialEntries: ['/bills/scan'] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return { api, router };
}

async function uploadInvoice() {
  const input = (await screen.findByTestId('bill-gallery')) as HTMLInputElement;
  await userEvent.upload(input, new File(['%PDF-1.4'], 'invoice.pdf', { type: 'application/pdf' }));
}

describe('Scan a bill: one tap when the company is known', () => {
  it('shows a summary with Save, and saves with a single tap once the page is left', async () => {
    setLanguage('en');
    const { api, router } = renderScan();
    await uploadInvoice();

    expect(await screen.findByText('Makedonski Telekom')).toBeTruthy();
    expect(screen.getByText(/Phone · remembered/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/^Saved · Makedonski Telekom/)).toBeTruthy();
    // Back on the camera step, ready for the next bill, and the form is gone.
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await router.navigate('/');
    await waitFor(() => expect(api.calls('POST /smart-import/commit')).toHaveLength(1));
  });

  it('Undo takes the expense back, so nothing is ever sent', async () => {
    setLanguage('en');
    const { api, router } = renderScan();
    await uploadInvoice();
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await router.navigate('/');
    expect(api.calls('POST /smart-import/commit')).toHaveLength(0);
  });

  it('Edit details opens the full form', async () => {
    setLanguage('en');
    renderScan();
    await uploadInvoice();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    expect((screen.getByLabelText('Total') as HTMLInputElement).value).toBe('4520');
  });
});

describe('Scan a bill: live camera', () => {
  it('opens the camera at once, with a shutter, Photo or PDF and Type it in', async () => {
    setLanguage('en');
    const stop = vi.fn();
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop }] })),
      },
    });
    const { router } = renderScan();

    expect(await screen.findByTestId('live-camera')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Photo or PDF' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Type it in' }).getAttribute('href')).toBe(
      '/expenses/new',
    );
    await router.navigate('/');
    await waitFor(() => expect(stop).toHaveBeenCalled());
  });

  it('falls back to the picture picker when the camera is refused', async () => {
    setLanguage('en');
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi.fn(async () => {
          throw new Error('denied');
        }),
      },
    });
    renderScan();
    expect(await screen.findByRole('button', { name: 'Take a photo' })).toBeTruthy();
    expect(screen.queryByTestId('live-camera')).toBeNull();
  });
});

describe('Scan a bill: suggested category', () => {
  it('fills in a category guessed from the shop and asks for a check instead of one-tap saving', async () => {
    setLanguage('en');
    renderScan({
      'GET /categories': {
        status: 200,
        body: {
          groups: [
            {
              id: 'g1',
              name: 'Home',
              categories: [{ id: 'c1', groupId: 'g1', name: 'Phone & internet', archived: false }],
            },
          ],
        },
      },
      'GET /smart-import/rules': { status: 200, body: { rules: [] } },
    });
    await uploadInvoice();

    expect(await screen.findByText(/Suggested from “/)).toBeTruthy();
    expect(screen.getByLabelText(/which category/i).textContent).toContain('Phone');
  });
});

describe('Scan a bill: the reader needs a connection once', () => {
  afterEach(() => window.localStorage.removeItem('pennypeak.readerLoaded'));

  async function pickerWhileOffline() {
    setLanguage('en');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    mockApi({
      'POST /auth/refresh': { status: 200, body: session },
      'GET /categories': { status: 200, body: { groups: [] } },
      'GET /smart-import/rules': { status: 200, body: { rules: [] } },
    });
    const router = createMemoryRouter(routes, { initialEntries: ['/bills/scan'] });
    render(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
    );
    await screen.findByTestId('bill-gallery');
  }

  it('says so next to the photo buttons while offline, before the reader was ever loaded', async () => {
    await pickerWhileOffline();
    expect(screen.getByText(/The bill reader has to be loaded online once/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Type it in' })).toBeTruthy();
  });

  it('says nothing once the reader has been loaded on this device', async () => {
    window.localStorage.setItem('pennypeak.readerLoaded', '1');
    await pickerWhileOffline();
    expect(screen.queryByText(/has to be loaded online once/)).toBeNull();
  });
});

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddButton } from './AddButton';
import { Toaster } from './Toaster';

const auth = vi.hoisted(() => ({ authedGet: vi.fn(), authedSend: vi.fn() }));
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => auth }));

const CATEGORY = '00000000-0000-4000-8000-0000000000c1';
const groups = [
  { id: 'g1', name: 'Food', categories: [{ id: CATEGORY, name: 'Groceries', archived: false }] },
];
const lunch = {
  id: 't1',
  kind: 'expense',
  categoryId: CATEGORY,
  categoryName: 'Groceries',
  amountMinor: 1_250,
  occurredOn: '2026-12-01',
  note: null,
  billId: null,
};

beforeEach(() => {
  auth.authedGet.mockImplementation(async (path: string) =>
    path === '/categories' ? { groups } : { transactions: [lunch] },
  );
  auth.authedSend.mockResolvedValue(lunch);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderButton() {
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <>
          <AddButton />
          <Toaster />
        </>
      ),
    },
    { path: '/bills/scan', element: <p>Camera</p> },
  ]);
  render(<RouterProvider router={router} />);
}

describe('AddButton', () => {
  it('offers three ways to add, each one tap away', async () => {
    const user = userEvent.setup();
    renderButton();
    await user.click(screen.getByRole('button', { name: 'Add an expense or bill' }));
    const dialog = screen.getByRole('dialog', { name: 'What would you like to add?' });
    expect(dialog.querySelectorAll('a, button[data-first]')).toHaveLength(3);
    await user.click(screen.getByRole('link', { name: /Scan a bill/ }));
    expect(await screen.findByText('Camera')).toBeTruthy();
  });

  it('closes with Escape and gives the focus back', async () => {
    const user = userEvent.setup();
    renderButton();
    await user.click(screen.getByRole('button', { name: 'Add an expense or bill' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add an expense or bill' }),
    );
  });

  it('saves an expense from an amount and a recent category, and can take it back', async () => {
    const user = userEvent.setup();
    renderButton();
    await user.click(screen.getByRole('button', { name: 'Add an expense or bill' }));
    await user.click(screen.getByRole('button', { name: /Type an expense/ }));
    await user.type(await screen.findByLabelText(/Amount/), '12.50');
    await user.click(screen.getByRole('button', { name: 'Groceries' }));
    await user.click(screen.getByRole('button', { name: 'Save expense' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith(
        'POST',
        '/transactions',
        expect.objectContaining({ categoryId: CATEGORY, amountMinor: 1_250 }),
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(auth.authedSend).toHaveBeenCalledWith('DELETE', '/transactions/t1'));
  });

  it('says what is missing without sending anything', async () => {
    const user = userEvent.setup();
    renderButton();
    await user.click(screen.getByRole('button', { name: 'Add an expense or bill' }));
    await user.click(screen.getByRole('button', { name: /Type an expense/ }));
    await user.click(await screen.findByRole('button', { name: 'Save expense' }));
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(2);
    expect(auth.authedSend).not.toHaveBeenCalled();
  });
});

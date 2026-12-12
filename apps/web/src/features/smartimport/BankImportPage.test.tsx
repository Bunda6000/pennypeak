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

describe('Bank import: save only the sorted lines', () => {
  it('saves what has a category and leaves the unanswered shops on the page', async () => {
    setLanguage('en');
    const api = mockApi({
      'POST /auth/refresh': { status: 200, body: session },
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
      'GET /smart-import/ai-status': { status: 200, body: { available: false } },
      'GET /smart-import/rules': {
        status: 200,
        body: { rules: [{ key: 'tineks', type: 'expense', categoryId: 'c1', hits: 3 }] },
      },
      'POST /smart-import/commit': {
        status: 200,
        body: { expensesAdded: 1, incomesAdded: 0, skipped: 0, rulesSaved: 0 },
      },
    });
    const router = createMemoryRouter(routes, { initialEntries: ['/bills/import'] });
    render(
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>,
    );

    const input = (await screen.findByLabelText(/choose/i)) as HTMLInputElement;
    const csv =
      'Date,Description,Amount\n2026-01-05,TINEKS 12,-100\n2026-01-06,QQQ ZZZ UNKNOWN,-50\n';
    await userEvent.upload(input, new File([csv], 'bank.csv', { type: 'text/csv' }));

    await userEvent.click(await screen.findByRole('button', { name: /looks right, continue/i }));
    const partial = await screen.findByRole('button', { name: /save the 1 sorted/i });
    await userEvent.click(partial);

    await waitFor(() => expect(api.calls('POST /smart-import/commit')).toHaveLength(1));
    const body = JSON.parse(String(api.calls('POST /smart-import/commit')[0]![1]!.body));
    expect(body.expenses).toHaveLength(1);
    expect(body.expenses[0].categoryId).toBe('c1');

    expect(await screen.findByText(/1 entries saved\. 1 still need a category/i)).toBeTruthy();
    expect(screen.queryAllByText(/TINEKS 12/)).toHaveLength(0);
    expect(screen.getAllByText(/QQQ ZZZ UNKNOWN/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /save the \d+ sorted/i })).toBeNull();
  });
});

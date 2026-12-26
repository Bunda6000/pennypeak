import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';

const auth = vi.hoisted(() => ({
  logout: vi.fn(),
  get: vi.fn(() => new Promise(() => undefined)),
}));
vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    state: {
      status: 'authenticated',
      user: {
        id: '1',
        email: 'a@b.com',
        displayName: 'Filip',
        country: 'MK',
        aiEmailBills: false,
        navBar: [],
      },
    },
    logout: auth.logout,
    authedGet: auth.get,
  }),
}));

function renderShell() {
  return render(
    <MemoryRouter initialEntries={['/goals']}>
      <AppShell>
        <p>Page content</p>
      </AppShell>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('AppShell', () => {
  it('shows every screen in the side menu and marks the current one', () => {
    renderShell();
    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'Home',
      'Bills',
      'Goals',
      'Coach',
      'Income',
      'Budget',
      'Categories',
      'Import',
      'Settings',
      'Feedback',
    ]);
    for (const link of within(nav).getAllByRole('link')) {
      expect(link.querySelector('svg path')).toBeTruthy();
    }
    expect(within(nav).getByRole('link', { name: 'Goals' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByText('Page content')).toBeTruthy();
    expect(screen.getByText('Filip')).toBeTruthy();
  });

  it('has four screens around the add button in the phone bar', () => {
    renderShell();
    const bar = screen.getByRole('navigation', { name: 'Quick menu' });
    const links = within(bar).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Home', 'Bills', 'Goals', 'Coach']);
    expect(links.map((link) => link.style.gridColumn)).toEqual(['1', '2', '4', '5']);
    expect(screen.getByRole('button', { name: 'Add an expense or bill' })).toBeTruthy();
  });

  it('opens the rest from the menu button, and closes with Escape', async () => {
    renderShell();
    expect(screen.queryByRole('navigation', { name: 'Menu' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const menu = screen.getByRole('navigation', { name: 'Menu' });
    expect(within(menu).getByRole('link', { name: 'Income' }).getAttribute('href')).toBe('/income');
    expect(screen.getByRole('button', { name: 'Close' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('navigation', { name: 'Menu' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Menu' }));
  });

  it('has no add button on screens that are for adding', () => {
    render(
      <MemoryRouter initialEntries={['/expenses/new']}>
        <AppShell>
          <p>x</p>
        </AppShell>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Add an expense or bill' })).toBeNull();
  });

  it('logs out', async () => {
    renderShell();
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(auth.logout).toHaveBeenCalled();
  });
});

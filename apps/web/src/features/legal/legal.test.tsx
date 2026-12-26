import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeleteAccountPage } from './DeleteAccountPage';
import { PrivacyPolicyPage } from './PrivacyPolicyPage';

const auth = vi.hoisted(() => ({
  state: { status: 'anonymous' } as Record<string, unknown>,
  deleteAccount: vi.fn(),
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

afterEach(() => {
  cleanup();
  auth.state = { status: 'anonymous' };
});

const renderAt = (page: React.ReactNode) => render(<MemoryRouter>{page}</MemoryRouter>);

describe('PrivacyPolicyPage', () => {
  it('is titled as a privacy policy and covers what Google Play asks for', () => {
    renderAt(<PrivacyPolicyPage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Privacy Policy/);
    for (const name of [
      'Who is responsible for your data',
      'What we collect',
      'Who we share it with',
      'How we protect it',
      'How long we keep it',
      'Deleting your account and data',
      'Your rights',
    ]) {
      expect(screen.getByRole('heading', { name })).toBeTruthy();
    }
  });

  it('links to the public deletion page', () => {
    renderAt(<PrivacyPolicyPage />);
    const link = screen.getByRole('link', { name: /delete-account/ });
    expect(link.getAttribute('href')).toBe('/delete-account');
  });
});

describe('DeleteAccountPage', () => {
  it('logged out: explains how to delete, by logging in or by email', () => {
    renderAt(<DeleteAccountPage />);
    expect(screen.getByRole('link', { name: 'Log in' }).getAttribute('href')).toBe('/login');
    expect(
      screen.getAllByRole('link').some((l) => l.getAttribute('href')?.startsWith('mailto:')),
    ).toBe(true);
    expect(screen.queryByRole('button', { name: 'Delete my account…' })).toBeNull();
  });

  it('logged in: offers the delete button right on the page', () => {
    auth.state = {
      status: 'authenticated',
      accessToken: 't',
      user: {
        id: 'u',
        email: 'filip@example.com',
        displayName: null,
        currency: 'USD',
        country: 'MK',
        aiEmailBills: false,
        navBar: [],
      },
    };
    renderAt(<DeleteAccountPage />);
    expect(screen.getByText('filip@example.com')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete my account…' })).toBeTruthy();
  });

  it('after deleting: confirms it', () => {
    auth.state = { status: 'anonymous', deleted: true };
    renderAt(<DeleteAccountPage />);
    expect(screen.getByRole('status').textContent).toBe(
      'Your account and all its data were deleted.',
    );
  });
});

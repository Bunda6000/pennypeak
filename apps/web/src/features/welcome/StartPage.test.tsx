import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { routes } from '../../routes';
import { mockApi, unauthorized } from '../../testing/mock-api';
import { AuthProvider } from '../auth/AuthContext';

afterEach(() => {
  cleanup();
  resetLanguage();
  setLanguage('en');
  vi.unstubAllGlobals();
});

function renderStart() {
  mockApi({ 'POST /auth/refresh': unauthorized });
  const router = createMemoryRouter(routes, { initialEntries: ['/start'] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

describe('start page', () => {
  it('offers the device and the cloud, and warns that a device has no backup by itself', async () => {
    renderStart();
    expect(await screen.findByText('Where should your data live?')).toBeTruthy();
    expect(screen.getByText(/On this device/)).toBeTruthy();
    expect(screen.getByText(/In the PennyPeak cloud/)).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('radio', { name: /On this device/ }));
    expect(screen.getByText(/nothing can bring your data back/)).toBeTruthy();
  });

  it('shows the start button only after choosing the device', async () => {
    const user = userEvent.setup();
    renderStart();
    await screen.findByText('Where should your data live?');
    expect(screen.queryByRole('button', { name: 'Start on this device' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: /On this device/ }));
    expect(screen.getByRole('button', { name: 'Start on this device' })).toBeTruthy();
  });

  it('sends the cloud choice to the register page', async () => {
    const user = userEvent.setup();
    const router = renderStart();
    await screen.findByText('Where should your data live?');
    await user.click(screen.getByRole('radio', { name: /In the PennyPeak cloud/ }));
    await user.click(screen.getByRole('link', { name: 'Continue with an account' }));
    expect(router.state.location.pathname).toBe('/register');
  });
});

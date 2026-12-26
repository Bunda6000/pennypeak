import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { routes } from '../../routes';
import { mockApi, session, unauthorized } from '../../testing/mock-api';
import { AuthProvider } from './AuthContext';

afterEach(() => {
  cleanup();
  resetLanguage();
  setLanguage('en');
  vi.unstubAllGlobals();
});

function renderRegister() {
  const router = createMemoryRouter(routes, { initialEntries: ['/register'] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

async function fillAndSubmit(email: string, password: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('RegisterPage', () => {
  it('shows inline errors and does not call the API when input is invalid', async () => {
    const api = mockApi({ 'POST /auth/refresh': unauthorized });
    renderRegister();

    await fillAndSubmit('not-an-email', 'short');

    expect(screen.getByText('Enter a valid email address')).toBeTruthy();
    expect(screen.getByText('Password must be at least 10 characters')).toBeTruthy();
    expect(api.calls('POST /auth/register')).toHaveLength(0);
  });

  it('shows the server error next to the email field when it is already registered', async () => {
    mockApi({
      'POST /auth/refresh': unauthorized,
      'POST /auth/register': {
        status: 409,
        body: {
          error: {
            code: 'EMAIL_ALREADY_REGISTERED',
            message: 'An account with this email already exists.',
            details: { email: 'An account with this email already exists' },
          },
        },
      },
    });
    renderRegister();

    await fillAndSubmit('filip@example.com', 'correct-horse-battery');

    expect(await screen.findByText('An account with this email already exists')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
  });

  it('logs the new account in at once and lands on the home screen, without a second login', async () => {
    const api = mockApi({
      'POST /auth/refresh': unauthorized,
      'POST /auth/register': { status: 201, body: session },
    });
    // The home screen asks for more than this test needs; answer those calls with an error.
    const known = api.fetchMock.getMockImplementation()!;
    api.fetchMock.mockImplementation(async (input, init) => {
      try {
        return await known(input, init);
      } catch {
        return new Response(JSON.stringify({ error: { code: 'X', message: 'x' } }), {
          status: 500,
        });
      }
    });
    const router = renderRegister();

    await fillAndSubmit('filip@example.com', 'correct-horse-battery');

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByRole('heading', { name: 'Log in' })).toBeNull();
  });

  it('sends the currency picked on the form, guessed from the phone first', async () => {
    vi.stubGlobal('navigator', { ...navigator, languages: ['mk-MK', 'en'] });
    const api = mockApi({
      'POST /auth/refresh': unauthorized,
      'POST /auth/register': { status: 500, body: { error: { code: 'X', message: 'Down' } } },
    });
    renderRegister();
    const currency = (await screen.findByLabelText('Currency')) as HTMLSelectElement;
    expect(currency.value).toBe('MKD');

    await userEvent.setup().selectOptions(currency, 'EUR');
    await fillAndSubmit('filip@example.com', 'correct-horse-battery');

    const [, init] = api.calls('POST /auth/register')[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      email: 'filip@example.com',
      password: 'correct-horse-battery',
      currency: 'EUR',
      country: 'MK',
    });
  });

  it('suggests the money of the country that is picked, before the currency', async () => {
    vi.stubGlobal('navigator', { ...navigator, languages: ['mk-MK', 'en'] });
    mockApi({ 'POST /auth/refresh': unauthorized });
    renderRegister();
    const country = await screen.findByLabelText('Country you live in');
    const currency = screen.getByLabelText('Currency') as HTMLSelectElement;
    expect(country.textContent).toContain('North Macedonia');
    expect(country.compareDocumentPosition(currency)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText(/Helps us read dates and currencies/)).toBeTruthy();
    const pick = async (words: string) => {
      await userEvent.click(country);
      await userEvent.type(screen.getByRole('searchbox'), `${words}{Enter}`);
    };
    await pick('united k');
    expect(country.textContent).toContain('United Kingdom');
    expect(currency.value).toBe('GBP');
    // The app has no lira: the currency stays as it was.
    await pick('tr');
    expect(currency.value).toBe('GBP');
  });

  it('offers the language switch and no account deletion link', async () => {
    mockApi({ 'POST /auth/refresh': unauthorized });
    renderRegister();
    expect(await screen.findByRole('group', { name: 'Language' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Delete your account' })).toBeNull();
  });
});

describe('RegisterPage in Macedonian', () => {
  it('shows the title, the labels and the button in Macedonian', async () => {
    mockApi({ 'POST /auth/refresh': unauthorized });
    setLanguage('mk');
    renderRegister();
    expect(await screen.findByRole('heading', { name: 'Направете профил' })).toBeTruthy();
    expect(screen.getByLabelText('Лозинка')).toBeTruthy();
    expect(screen.getByLabelText('Име (незадолжително)')).toBeTruthy();
    expect(screen.getByLabelText('Валута')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Направете профил' })).toBeTruthy();
  });
});

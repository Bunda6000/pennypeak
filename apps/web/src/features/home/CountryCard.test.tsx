import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountryCard } from './CountryCard';

const auth = vi.hoisted(() => ({
  state: { status: 'authenticated', user: { country: null as string | null | undefined } },
  changeCountry: vi.fn(async () => undefined),
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));
const guess = vi.hoisted(() => ({ guessCountry: () => 'AT' }));
vi.mock('../../countryGuess', () => guess);

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  auth.state.user.country = null;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CountryCard', () => {
  it('asks people who have not said, starting from the phone’s country', async () => {
    render(<CountryCard />);
    expect(screen.getByLabelText('Country you live in').textContent).toContain('Austria');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(auth.changeCountry).toHaveBeenCalledWith('AT');
  });

  it('asks once', async () => {
    render(<CountryCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    cleanup();
    const { container } = render(<CountryCard />);
    expect(container.innerHTML).toBe('');
  });

  it.each(['MK', undefined])('does not ask when the country is %s', (country) => {
    auth.state.user.country = country;
    const { container } = render(<CountryCard />);
    expect(container.innerHTML).toBe('');
  });
});

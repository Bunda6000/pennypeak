import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { SettingsPage } from './SettingsPage';

const auth = vi.hoisted(() => ({
  state: { status: 'authenticated', user: { country: 'MK' } },
  changeCurrency: vi.fn(),
  changeCountry: vi.fn(),
  logoutEverywhere: vi.fn(),
  deleteAccount: vi.fn(),
  // The coach settings section loads its own data; these tests are about the rest of the page.
  authedGet: vi.fn(() => new Promise(() => {})),
  authedSend: vi.fn(),
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  resetLanguage();
});

const renderPage = (at = '/settings') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <SettingsPage />
    </MemoryRouter>,
  );

describe('SettingsPage', () => {
  it('offers MKD and the ten most traded currencies, starting on the current one', () => {
    renderPage('/settings#currency');
    const select = screen.getByLabelText('Currency') as HTMLSelectElement;
    const codes = Array.from(select.options).map((o) => o.value);
    expect(codes).toEqual([
      'USD',
      'EUR',
      'JPY',
      'GBP',
      'CNY',
      'AUD',
      'CAD',
      'CHF',
      'HKD',
      'SGD',
      'MKD',
    ]);
    expect(select.value).toBe('MKD');
  });

  it('saves the chosen currency and says so, without any conversion', async () => {
    auth.changeCurrency.mockResolvedValue(undefined);
    renderPage('/settings#currency');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'GBP');
    expect(auth.changeCurrency).toHaveBeenCalledWith('GBP');
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  it('changes the country from a list that can be searched, and leaves the currency alone', async () => {
    auth.changeCountry.mockResolvedValue(undefined);
    renderPage('/settings#currency');
    const field = screen.getByLabelText('Country you live in');
    expect(field.textContent).toContain('North Macedonia');
    await userEvent.click(field);
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search countries' }),
      'turk{Enter}',
    );
    expect(auth.changeCountry).toHaveBeenCalledWith('TR');
    expect(auth.changeCurrency).not.toHaveBeenCalled();
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  it('offers the money of the new country instead of changing it unasked', async () => {
    auth.changeCountry.mockResolvedValue(undefined);
    auth.changeCurrency.mockResolvedValue(undefined);
    renderPage('/settings#currency');
    await userEvent.click(screen.getByLabelText('Country you live in'));
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search countries' }),
      'united king{Enter}',
    );
    expect(auth.changeCurrency).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Use GBP' }));
    expect(auth.changeCurrency).toHaveBeenCalledWith('GBP');
    expect(screen.queryByRole('button', { name: 'Use GBP' })).toBeNull();
  });

  it('says so when saving fails', async () => {
    auth.changeCurrency.mockRejectedValue(new Error('offline'));
    renderPage('/settings#currency');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'GBP');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not save. Please try again.',
    );
  });

  it('logs out everywhere on request', async () => {
    auth.logoutEverywhere.mockResolvedValue(undefined);
    renderPage('/settings#security');
    await userEvent.click(screen.getByRole('button', { name: 'Log out everywhere' }));
    expect(auth.logoutEverywhere).toHaveBeenCalledTimes(1);
  });
});

describe('SettingsPage account deletion and privacy', () => {
  it('offers to delete the account and links the privacy policy', () => {
    renderPage('/settings#security');
    expect(screen.getByRole('button', { name: 'Delete my account…' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Privacy policy' }).getAttribute('href')).toBe(
      '/privacy',
    );
  });
});

describe('SettingsPage in Macedonian', () => {
  it('shows the headings and the buttons in Macedonian', () => {
    setLanguage('mk');
    renderPage('/settings#security');
    expect(screen.getByRole('heading', { name: /Земја и валута/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Одјавете се насекаде' })).toBeTruthy();
  });
});

describe('SettingsPage groups', () => {
  beforeEach(() => setLanguage('en'));

  it('is a short list of subjects, each opened in place', async () => {
    renderPage();
    expect(screen.queryByLabelText('Currency')).toBeNull();
    const currency = screen.getByRole('button', { name: /^Country and currency/ });
    expect(currency.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(currency);
    expect(screen.getByRole('combobox', { name: 'Currency' })).toBeTruthy();
  });

  it('offers light, dark and the phone’s own setting', async () => {
    localStorage.clear();
    renderPage('/settings#look');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    await userEvent.click(screen.getByRole('radio', { name: /^Dark/ }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    await userEvent.click(screen.getByRole('radio', { name: /^Light/ }));
    expect(document.documentElement.dataset.theme).toBe('light');
    localStorage.clear();
  });
});

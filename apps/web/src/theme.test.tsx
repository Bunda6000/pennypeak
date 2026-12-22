import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, getPreference, setPreference, THEME_KEY, useThemePreference } from './theme';

function Picker() {
  const [theme, setTheme] = useThemePreference();
  return (
    <button type="button" onClick={() => setTheme('dark')}>
      {theme}
    </button>
  );
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});
afterEach(cleanup);

describe('theme', () => {
  it('follows the phone until a choice is made', () => {
    expect(getPreference()).toBe('system');
    expect(applyTheme()).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('saves the choice and puts it on the page', () => {
    setPreference('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    setPreference('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('ignores a saved value it does not know', () => {
    localStorage.setItem(THEME_KEY, 'purple');
    expect(getPreference()).toBe('system');
  });

  it('updates components when the choice changes', async () => {
    render(<Picker />);
    expect(screen.getByRole('button').textContent).toBe('system');
    await userEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button').textContent).toBe('dark');
  });

  it('turns a style that no longer exists into the theme it was built on', () => {
    for (const [style, theme] of [
      ['glass', 'dark'],
      ['minted', 'dark'],
      ['ledger', 'light'],
      ['blocks', 'light'],
    ]) {
      localStorage.setItem(THEME_KEY, style!);
      expect(getPreference()).toBe(theme);
      expect(applyTheme()).toBe(theme);
    }
  });
});

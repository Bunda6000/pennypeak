import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { QuoteLine } from './QuoteLine';
import { quoteForDay } from './quotes';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 6, 9, 0, 0)); // 6 Dec 2026, local time
});
afterEach(() => {
  cleanup();
  resetLanguage();
  vi.useRealTimers();
});

describe('QuoteLine', () => {
  it("shows today's quote and its author, with nothing to close", () => {
    render(<QuoteLine />);
    const quote = quoteForDay('2026-12-06');
    expect(screen.getByText(`“${quote.text.en}”`)).toBeTruthy();
    expect(screen.getByText(`— ${quote.author.en}`)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows it in Macedonian', () => {
    setLanguage('mk');
    render(<QuoteLine />);
    expect(screen.getByText(`“${quoteForDay('2026-12-06').text.mk}”`)).toBeTruthy();
  });
});

import { COUNTRY_CODES, RATE_CURRENCIES } from '@pennypeak/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dateFormat } from './dates';
import { MK_COUNTRIES, MK_CURRENCIES } from './names.mk';

const day = new Date('2026-12-26T00:00:00Z');
const options = { day: 'numeric', month: 'long', timeZone: 'UTC' } as const;

afterEach(() => vi.restoreAllMocks());

describe('dates in Macedonian', () => {
  it('are written in letters where the browser has no Macedonian', () => {
    vi.spyOn(Intl.DateTimeFormat, 'supportedLocalesOf').mockReturnValue([]);
    expect(dateFormat('mk-MK', options).format(day)).toBe('26 декември');
    expect(
      dateFormat('mk-MK', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(day),
    ).toBe('декември 2026');
    expect(dateFormat('mk-MK', { month: 'short', timeZone: 'UTC' }).format(day)).toBe('дек.');
    expect(dateFormat('mk-MK', { ...options, weekday: 'long' }).format(day)).toMatch(/^сабота/);
    const september = new Date('2026-09-05T00:00:00Z');
    expect(dateFormat('mk-MK', { month: 'short', timeZone: 'UTC' }).format(september)).toBe('сеп.');
  });

  it('leave other languages to the browser', () => {
    expect(dateFormat('de-DE', options).format(day)).toBe('26. Dezember');
  });
});

it('has a Macedonian name for every country and currency', () => {
  expect(Object.keys(MK_COUNTRIES)).toEqual([...COUNTRY_CODES]);
  expect(Object.keys(MK_CURRENCIES)).toEqual([...RATE_CURRENCIES]);
  expect(MK_COUNTRIES.MK).toBe('Северна Македонија');
});

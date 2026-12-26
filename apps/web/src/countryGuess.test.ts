import { describe, expect, it } from 'vitest';
import { countryOfTimeZone, guessCountry } from './countryGuess';

describe('guessCountry', () => {
  it('goes by the clock, because an English phone says nothing about where its owner lives', () => {
    expect(guessCountry(['en-GB'], 'Europe/Skopje')).toBe('MK');
    expect(guessCountry(['en-US'], 'Europe/Berlin')).toBe('DE');
    expect(guessCountry(['mk-MK'], 'America/Chicago')).toBe('US');
  });

  it('goes by the language when the clock names no country', () => {
    expect(countryOfTimeZone('UTC')).toBeNull();
    expect(guessCountry(['de-Latn-AT'], 'UTC')).toBe('AT');
    expect(guessCountry(['en'], 'UTC')).toBeNull();
  });
});

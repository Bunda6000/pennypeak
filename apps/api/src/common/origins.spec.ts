import { describe, expect, it } from 'vitest';
import { allowedOrigins } from './origins.js';

describe('allowedOrigins', () => {
  it('lists WEB_ORIGIN entries as they are outside production', () => {
    expect(allowedOrigins({ WEB_ORIGIN: 'https://a.test, https://b.test' })).toEqual([
      'https://a.test',
      'https://b.test',
    ]);
  });

  it('always allows the PennyPeak address first in production, once', () => {
    const old = allowedOrigins({
      NODE_ENV: 'production',
      WEB_ORIGIN: 'https://nestmint.vercel.app',
    });
    expect(old).toEqual([
      'https://pennypeak.mijakforge.com',
      'https://pennypeak.vercel.app',
      'https://nestmint.vercel.app',
    ]);
    const both = allowedOrigins({
      NODE_ENV: 'production',
      WEB_ORIGIN: 'https://nestmint.vercel.app,https://pennypeak.vercel.app',
    });
    expect(both).toEqual([
      'https://pennypeak.mijakforge.com',
      'https://pennypeak.vercel.app',
      'https://nestmint.vercel.app',
    ]);
  });
});

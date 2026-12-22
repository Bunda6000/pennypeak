import { describe, expect, it } from 'vitest';
import { readForwardingConfirmation, siteOf } from './forwarding-confirmation.js';

const read = (from: string, subject: string, text: string, html?: string) =>
  readForwardingConfirmation({ from, subject, text, html });

describe('readForwardingConfirmation', () => {
  it("finds Gmail's code, in any language", () => {
    const from = 'forwarding-noreply@google.com';
    expect(read(from, 'Gmail Forwarding Confirmation (#123456789)', '')).toEqual({
      provider: 'Gmail',
      code: '123456789',
      link: null,
    });
    expect(read(from, 'Gmail', 'Код за потврда: 987654321')?.code).toBe('987654321');
  });

  it("takes a link only when it stays on the provider's own site", () => {
    const subject = 'Please verify your forwarding address';
    const good = 'https://mail.provider.test/forward/verify?a=1&b=2';
    expect(read('no-reply@provider.test', subject, `Open ${good}.`)).toEqual({
      provider: 'provider.test',
      code: null,
      link: good,
    });
    const html = `<a href="${good.replace('&', '&amp;')}">Verify</a>`;
    expect(read('no-reply@provider.test', subject, 'Verify', html)?.link).toBe(good);
    for (const bad of [
      'https://evil.test/verify',
      'http://mail.provider.test/verify',
      'https://provider.test@evil.test/verify',
      'https://provider.test.evil.test/verify',
    ]) {
      expect(read('no-reply@provider.test', subject, bad)).toBeNull();
    }
  });

  it('leaves other mail alone', () => {
    expect(read('bills@telekom.mk', 'Your bill', 'Payment confirmed')).toBeNull();
    expect(read('no-reply@google.com', 'Security alert', 'Forward. Verify code 12345')).toBeNull();
  });
});

describe('siteOf', () => {
  it('knows endings of two parts', () => {
    expect(siteOf('a.b.yahoo.com')).toBe('yahoo.com');
    expect(siteOf('x.telekom.com.mk')).toBe('telekom.com.mk');
    expect(siteOf('telekom.mk')).toBe('telekom.mk');
  });
});

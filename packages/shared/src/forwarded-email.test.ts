import { describe, expect, it } from 'vitest';
import { unwrapForwarded } from './forwarded-email.js';

const me = 'me@example.com';

describe('unwrapForwarded', () => {
  it('leaves an email alone that was not forwarded by hand', () => {
    const email = { from: 'a@shop.test', subject: 'Invoice', text: 'From: b@x.test\nTotal: 5' };
    expect(unwrapForwarded(email)).toBe(email);
  });

  it('reads the Gmail layout', () => {
    const text =
      '---------- Forwarded message ---------\nFrom: Water Company <bills@water.test>\nDate: Mon, 21 Dec 2026\nSubject: Your invoice\nTo: <me@example.com>\n\nAmount due: 500';
    expect(unwrapForwarded({ from: me, subject: 'Fwd: Your invoice', text })).toMatchObject({
      from: 'bills@water.test',
      subject: 'Your invoice',
    });
  });

  it('reads the Outlook layout, which has only the subject to go by', () => {
    const text =
      'From: Water <bills@water.test>\nSent: Monday\nTo: Me <me@example.com>\nSubject: Your invoice\n\nAmount due: 500';
    expect(unwrapForwarded({ from: me, subject: 'FW: Your invoice', text }).from).toBe(
      'bills@water.test',
    );
  });

  it('reads Apple Mail, and header lines split up by HTML', () => {
    const text =
      'Begin forwarded message:\nFrom: \nWater\n<bills@water.test>\nSubject: \nYour invoice\nDate: 21 December';
    expect(unwrapForwarded({ from: me, subject: 'Fwd: Bill', text })).toMatchObject({
      from: 'bills@water.test',
      subject: 'Your invoice',
    });
  });

  it('reads German, French and Macedonian header lines', () => {
    for (const [prefix, from, subject] of [
      ['WG', 'Von', 'Betreff'],
      ['TR', 'De', 'Objet'],
      ['Fwd', 'Од', 'Наслов'],
    ]) {
      const text = `${from}: X <x@firm.test>\n${subject}: Rechnung 1`;
      expect(unwrapForwarded({ from: me, subject: `${prefix}: y`, text })).toMatchObject({
        from: 'x@firm.test',
        subject: 'Rechnung 1',
      });
    }
  });

  it('keeps the person as the sender when no other address is found', () => {
    expect(unwrapForwarded({ from: me, subject: 'Fwd: Bill', text: 'Total: 500' })).toEqual({
      from: me,
      subject: 'Bill',
      text: 'Total: 500',
    });
  });
});

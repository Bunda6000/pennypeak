import { afterEach, describe, expect, it } from 'vitest';
import { anyUnsure, readBillAiChoice, unsureOf, writeBillAiChoice } from './billAi';

afterEach(() => localStorage.clear());

describe('bill AI choice', () => {
  it('is not asked yet until the person answers, and remembers the answer', () => {
    expect(readBillAiChoice()).toBeNull();
    writeBillAiChoice('on');
    expect(readBillAiChoice()).toBe('on');
    writeBillAiChoice('off');
    expect(readBillAiChoice()).toBe('off');
  });
});

describe('unsureOf', () => {
  const today = '2026-12-13';
  it('marks only what the reader did not find', () => {
    expect(unsureOf({ merchant: 'Vero', amount: 1240, date: '2026-12-11' }, today)).toEqual({
      merchant: false,
      amount: false,
      day: false,
    });
    const gaps = unsureOf({ merchant: ' ', amount: null, date: null }, today);
    expect(gaps).toEqual({ merchant: true, amount: true, day: true });
    expect(anyUnsure(gaps)).toBe(true);
  });
  it('treats a date in the future as unsure', () => {
    expect(unsureOf({ merchant: 'Vero', amount: 5, date: '2026-12-20' }, today).day).toBe(true);
  });

  it('doubts a shop name with digits inside its words', () => {
    expect(unsureOf({ merchant: 'не3б3е35', amount: 5, date: '2026-12-11' }, today).merchant).toBe(
      true,
    );
    expect(
      unsureOf({ merchant: 'Vero Market', amount: 5, date: '2026-12-11' }, today).merchant,
    ).toBe(false);
  });

  it('doubts a total far below the biggest amount on the bill', () => {
    const text = 'ВКУПЕН ПРОМЕТ 623,00\nДАТУМ 13-12-2026 12:11';
    expect(unsureOf({ merchant: 'Vero', amount: 10, date: '2026-12-13' }, today, text).amount).toBe(
      true,
    );
    expect(
      unsureOf({ merchant: 'Vero', amount: 623, date: '2026-12-13' }, today, text).amount,
    ).toBe(false);
  });
});

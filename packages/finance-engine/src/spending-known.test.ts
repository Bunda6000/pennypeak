import { describe, expect, it } from 'vitest';
import { isFullMonth, monthSpendingKnown, readyOn, type SpendingDay } from './spending-known.js';

const entries = (month: string, ...days: number[]): SpendingDay[] =>
  days.map((d) => ({ day: `${month}-${String(d).padStart(2, '0')}`, source: 'entry' }));
const estimate = (day: string): SpendingDay => ({ day, source: 'estimate' });

describe('isFullMonth', () => {
  it('needs five different days that reach from the start to the end', () => {
    expect(isFullMonth('2026-11', entries('2026-11', 3, 8, 12, 20, 30))).toBe(true);
    expect(isFullMonth('2026-11', entries('2026-11', 3, 8, 12, 30))).toBe(false);
    expect(isFullMonth('2026-11', entries('2026-11', 8, 9, 12, 20, 30))).toBe(false);
    expect(isFullMonth('2026-11', entries('2026-11', 1, 2, 3, 4, 5))).toBe(false);
    expect(isFullMonth('2026-11', [])).toBe(false);
  });

  it('counts several entries on one day once', () => {
    expect(isFullMonth('2026-11', entries('2026-11', 1, 1, 1, 1, 30))).toBe(false);
  });

  it('lets a rough number stand for the start, but not for the rest', () => {
    const rest = entries('2026-11', 15, 18, 20, 24, 29);
    expect(isFullMonth('2026-11', rest)).toBe(false);
    expect(isFullMonth('2026-11', [estimate('2026-11-14'), ...rest])).toBe(true);
    expect(isFullMonth('2026-11', [estimate('2026-11-29')])).toBe(false);
  });

  it('takes a month from the spreadsheet as it is', () => {
    expect(isFullMonth('2022-05', [{ day: '2022-05-01', source: 'sheet' }])).toBe(true);
  });
});

describe('monthSpendingKnown', () => {
  it('does not know the month from two things added late in it', () => {
    expect(monthSpendingKnown('2026-12-26', entries('2026-12', 26))).toEqual({
      known: 'unknown',
      entryDays: 1,
      quietDays: 0,
      paceKnown: false,
    });
    expect(monthSpendingKnown('2026-12-26', []).quietDays).toBeNull();
  });

  it('knows it about once there is a rough number', () => {
    const known = monthSpendingKnown('2026-12-26', [estimate('2026-12-26')]);
    expect(known).toMatchObject({ known: 'about', paceKnown: false, quietDays: 0 });
  });

  it('knows it exactly from the first week on, and the pace from five days on', () => {
    expect(monthSpendingKnown('2026-12-10', entries('2026-12', 2, 5, 9))).toMatchObject({
      known: 'exact',
      paceKnown: false,
    });
    expect(monthSpendingKnown('2026-12-10', entries('2026-12', 2, 4, 5, 7, 9)).paceKnown).toBe(
      true,
    );
  });

  it('stops judging the pace after a week with nothing new', () => {
    const days = entries('2026-12', 2, 4, 5, 7, 12);
    expect(monthSpendingKnown('2026-12-18', days).paceKnown).toBe(true);
    expect(monthSpendingKnown('2026-12-19', days)).toMatchObject({
      known: 'exact',
      quietDays: 7,
      paceKnown: false,
    });
  });

  it('does not ask on the first day, nor in the first week after a month with spending', () => {
    expect(monthSpendingKnown('2027-01-01', []).known).toBe('exact');
    expect(monthSpendingKnown('2027-01-04', []).known).toBe('unknown');
    expect(monthSpendingKnown('2027-01-04', entries('2026-12', 29))).toMatchObject({
      known: 'exact',
      quietDays: 6,
    });
    expect(monthSpendingKnown('2027-01-08', entries('2026-12', 29)).known).toBe('unknown');
  });
});

describe('weeks from balance checks', () => {
  const week = (from: string, day: string): SpendingDay => ({ day, from, source: 'week' });

  it('make a full month without anything typed in', () => {
    const weeks = [
      week('2027-01-03', '2027-01-10'),
      week('2027-01-10', '2027-01-17'),
      week('2027-01-17', '2027-01-24'),
      week('2027-01-24', '2027-01-31'),
    ];
    expect(isFullMonth('2027-01', weeks)).toBe(true);
    expect(isFullMonth('2027-01', weeks.slice(2))).toBe(false);
  });

  it('know the month about, from its start on', () => {
    expect(monthSpendingKnown('2027-01-10', [week('2027-01-03', '2027-01-10')])).toEqual({
      known: 'about',
      entryDays: 7,
      quietDays: 0,
      paceKnown: true,
    });
    expect(monthSpendingKnown('2027-01-24', [week('2027-01-17', '2027-01-24')]).known).toBe(
      'unknown',
    );
  });
});

describe('readyOn', () => {
  it('is next month only when this one can still be full', () => {
    expect(readyOn('2026-12-26', [])).toBe('2027-02-01');
    expect(readyOn('2026-12-26', [estimate('2026-12-26')])).toBe('2027-01-01');
    expect(readyOn('2026-12-30', [estimate('2026-12-30')])).toBe('2027-02-01');
    expect(readyOn('2026-12-10', entries('2026-12', 2))).toBe('2027-01-01');
  });
});

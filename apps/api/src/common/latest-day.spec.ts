import { describe, expect, it } from 'vitest';
import { latestDay } from './latest-day.js';

describe('latestDay', () => {
  it('lets a phone that is already on the next calendar day through', () => {
    // 23:12 UTC on 12 Dec is 00:12 on 13 Dec in Skopje.
    const now = new Date('2026-12-12T23:12:00Z');
    expect('2026-12-13' <= latestDay(now)).toBe(true);
  });

  it('still refuses two days ahead', () => {
    const now = new Date('2026-12-12T23:12:00Z');
    expect('2026-12-14' <= latestDay(now)).toBe(false);
    expect(latestDay(now)).toBe('2026-12-13');
  });
});

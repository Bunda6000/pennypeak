import { describe, expect, it } from 'vitest';
import { rubberBand } from './motion';

describe('rubberBand', () => {
  it('follows the finger less and less and never passes the limit', () => {
    expect(rubberBand(0)).toBe(0);
    expect(rubberBand(20)).toBeGreaterThan(5);
    expect(rubberBand(20)).toBeLessThan(20);
    expect(rubberBand(200)).toBeGreaterThan(rubberBand(100));
    expect(rubberBand(10_000)).toBeLessThan(56);
  });
  it('works in both directions', () => {
    expect(rubberBand(-80)).toBe(-rubberBand(80));
  });
});

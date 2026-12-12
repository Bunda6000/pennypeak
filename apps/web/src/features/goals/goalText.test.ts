import { describe, expect, it } from 'vitest';
import { statusKey } from './goalText';

describe('statusKey', () => {
  it('says not started only when nothing is saved', () => {
    expect(statusKey({ status: 'no_pace', savedMinor: 0 })).toBe('goals.status.not_started');
    expect(statusKey({ status: 'no_pace', savedMinor: 150000000 })).toBe('goals.status.no_pace');
  });

  it('leaves the other statuses alone', () => {
    expect(statusKey({ status: 'on_track', savedMinor: 0 })).toBe('goals.status.on_track');
    expect(statusKey({ status: 'done', savedMinor: 5 })).toBe('goals.status.done');
  });
});

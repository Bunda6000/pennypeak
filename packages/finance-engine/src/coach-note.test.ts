import { describe, expect, it } from 'vitest';
import { coachNote, type NoteGoal } from './coach-note.js';

const emergency: NoteGoal = {
  id: 'g1',
  name: 'Emergency fund',
  priority: 2,
  savedMinor: 315_000,
  targetMinor: 750_000,
  remainingMinor: 435_000,
  paceMinor: 40_000,
  completionMonth: '2027-10',
};
const base = { month: '2026-12', daysInMonth: 31, plannedMinor: 150_000, goals: [emergency] };

describe('coachNote', () => {
  it('stays quiet without a plan or in the first days', () => {
    expect(coachNote({ ...base, dayOfMonth: 12, plannedMinor: 0, spentMinor: 100 })).toBeNull();
    expect(coachNote({ ...base, dayOfMonth: 4, spentMinor: 10_000 })).toBeNull();
  });

  it('says under pace and shows how it was worked out', () => {
    const note = coachNote({ ...base, dayOfMonth: 12, spentMinor: 40_000 })!;
    expect(note.status).toBe('under');
    expect(note.expectedMinor).toBe(58_065); // 1,500 × 12 ÷ 31
    expect(note.gapMinor).toBe(18_065);
    expect(note.monthSharePercent).toBe(39);
    expect(note.projectedMinor).toBe(103_333); // 400 ÷ (12 ÷ 31)
    expect(note.projectedLeftMinor).toBe(46_667);
  });

  it('works out what the unspent money does for the goal', () => {
    const note = coachNote({ ...base, dayOfMonth: 12, spentMinor: 40_000 })!;
    // Left 466.67, put aside whole units: 466.
    expect(note.goal).toMatchObject({
      goalId: 'g1',
      amountMinor: 46_600,
      restMinor: 388_400,
      // It goes in once: 4,350 ÷ 400 = 10.9 months, then 3,884 ÷ 400 = 9.7 months.
      monthsBefore: 10.9,
      monthsAfter: 9.7,
      monthsSooner: 1,
      completionBefore: '2027-10',
      completionAfter: '2027-09',
    });
  });

  it('is on track within five percent of the plan', () => {
    const note = coachNote({ ...base, dayOfMonth: 12, spentMinor: 55_000 })!;
    expect(note.status).toBe('on_track');
    expect(note.goal).toBeNull();
  });

  it('says over pace and offers no goal move', () => {
    const note = coachNote({ ...base, dayOfMonth: 12, spentMinor: 90_000 })!;
    expect(note.status).toBe('over');
    expect(note.projectedLeftMinor).toBeLessThan(0);
    expect(note.goal).toBeNull();
  });

  it('picks the highest-priority goal and never puts in more than it needs', () => {
    const car: NoteGoal = {
      ...emergency,
      id: 'g2',
      name: 'Car',
      priority: 1,
      remainingMinor: 20_000,
      paceMinor: 5_000,
      completionMonth: '2027-03',
    };
    const note = coachNote({
      ...base,
      goals: [emergency, car],
      dayOfMonth: 12,
      spentMinor: 40_000,
    })!;
    expect(note.goal?.goalId).toBe('g2');
    expect(note.goal?.amountMinor).toBe(20_000);
  });

  it('handles a goal with no pace today', () => {
    const idle: NoteGoal = { ...emergency, paceMinor: 0, completionMonth: null };
    const note = coachNote({ ...base, goals: [idle], dayOfMonth: 12, spentMinor: 40_000 })!;
    expect(note.goal).toMatchObject({
      monthsBefore: null,
      monthsSooner: null,
      completionBefore: null,
      completionAfter: null,
      restMinor: 388_400,
    });
  });

  it('offers nothing when the leftover would not move the goal', () => {
    const slow: NoteGoal = { ...emergency, remainingMinor: 100_000_000, paceMinor: 5_000_000 };
    const note = coachNote({ ...base, goals: [slow], dayOfMonth: 12, spentMinor: 10_000 })!;
    expect(note.goal).toBeNull();
  });
});

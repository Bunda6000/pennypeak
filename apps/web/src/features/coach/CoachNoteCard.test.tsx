import type { CoachNoteResponse } from '@pennypeak/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoachNoteCard } from './CoachNoteCard';

const auth = vi.hoisted(() => ({ authedSend: vi.fn() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

const note: CoachNoteResponse = {
  month: '2026-12',
  status: 'under',
  plannedMinor: 150_000,
  spentMinor: 40_000,
  expectedMinor: 58_065,
  gapMinor: 18_065,
  monthSharePercent: 39,
  projectedMinor: 103_333,
  projectedLeftMinor: 46_667,
  daysElapsed: 12,
  goal: {
    goalId: 'g1',
    name: 'Emergency fund',
    savedMinor: 315_000,
    targetMinor: 750_000,
    remainingMinor: 435_000,
    paceMinor: 40_000,
    amountMinor: 46_600,
    restMinor: 388_400,
    completionBefore: '2027-10',
    completionAfter: '2027-09',
    monthsBefore: 10.9,
    monthsAfter: 9.7,
    monthsSooner: 1,
  },
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('CoachNoteCard', () => {
  it('greets, says where spending stands and what the leftover would do', () => {
    render(<CoachNoteCard note={note} name="Filip" onNotNow={() => {}} />);
    const card = screen.getByTestId('coach-note');
    expect(card.textContent).toContain('Filip');
    expect(card.textContent).toContain('under your spending pace');
    expect(card.textContent).toContain('Emergency fund');
    expect(card.textContent).toContain('1 month sooner');
    expect(card.textContent).toContain('Based on what you added in the first 12 days');
  });

  it('puts the money aside as a contribution to the goal', async () => {
    auth.authedSend.mockResolvedValue({});
    render(<CoachNoteCard note={note} name="Filip" onNotNow={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /Put .* aside/ }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith('POST', '/goals/g1/contributions', {
        amountMinor: 46_600,
        occurredOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      }),
    );
    expect((await screen.findByRole('status')).textContent).toContain('added to Emergency fund');
    expect(screen.queryByRole('button', { name: /Put .* aside/ })).toBeNull();
  });

  it('says so when the money could not be added, and lets the person retry', async () => {
    auth.authedSend.mockRejectedValue(new Error('no'));
    render(<CoachNoteCard note={note} name="Filip" onNotNow={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /Put .* aside/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Could not add the money');
    expect(screen.getByRole('button', { name: /Put .* aside/ })).toBeTruthy();
  });

  it('hides with "Not now" and offers no goal move without a goal', async () => {
    const onNotNow = vi.fn();
    render(<CoachNoteCard note={{ ...note, goal: null }} name="Filip" onNotNow={onNotNow} />);
    expect(screen.queryByRole('button', { name: /Put .* aside/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onNotNow).toHaveBeenCalledOnce();
  });
});

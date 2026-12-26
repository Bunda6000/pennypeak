import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoachWaitingCard } from './CoachWaitingCard';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ authedSend: vi.fn() }) }));
afterEach(cleanup);

const show = (known: 'exact' | 'about' | 'unknown', entryDays: number, quietDays: number | null) =>
  render(
    <MemoryRouter>
      <CoachWaitingCard waiting={{ known, entryDays, neededDays: 5, quietDays }} />
    </MemoryRouter>,
  );
const button = () => screen.queryByRole('button', { name: 'Tell us in one number' });

describe('CoachWaitingCard', () => {
  it('asks for one number when the start of the month is missing', () => {
    show('unknown', 1, 0);
    expect(screen.getByText(/not what you have spent since the month began/)).toBeTruthy();
    expect(button()).toBeTruthy();
  });

  it('says how many days are still needed, without asking again', () => {
    show('about', 1, 0);
    expect(
      screen.getByText('I need spending on 5 different days this month. So far: 1.'),
    ).toBeTruthy();
    expect(button()).toBeNull();
  });

  it('says when nothing was added for a week', () => {
    show('exact', 7, 14);
    expect(screen.getByText(/nothing for 14 days/)).toBeTruthy();
    expect(button()).toBeTruthy();
  });
});

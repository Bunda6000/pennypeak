import type { CoachCategoryResponse, GoalResponse } from '@pennypeak/shared';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoachNoteStrip } from '../home/CoachNoteStrip';
import { CoachCalmCard } from './CoachCalmCard';
import { CoachCategoryCard } from './CoachCategoryCard';

const auth = vi.hoisted(() => ({ authedSend: vi.fn(), authedGet: vi.fn() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

const high: CoachCategoryResponse = {
  category: {
    categoryId: 'r',
    categoryName: 'Restaurants',
    spentMinor: 1_390_000,
    usualByNowMinor: 1_030_000,
    usualMonthMinor: 1_880_000,
    state: 'above',
    limitMinor: null,
    limitState: null,
    about: false,
  },
  month: '2027-01',
  day: 17,
  daysInMonth: 31,
  suggestedLimitMinor: 1_500_000,
};
const sea = {
  name: 'Sea',
  archived: false,
  priority: 1,
  targetMinor: 10_000_000,
  remainingMinor: 9_000_000,
  savedMinor: 1_000_000,
  paceMinor: 1_500_000,
} as GoalResponse;
const lift = {
  goalId: 'g1',
  name: 'Sea',
  savedMinor: 1_000_000,
  targetMinor: 10_000_000,
  remainingMinor: 9_000_000,
  paceMinor: 1_500_000,
  amountMinor: 7_000_000,
  completionBefore: '2027-06',
  completionAfter: '2027-02',
  monthsBefore: 6,
  monthsAfter: 1.3,
  restMinor: 2_000_000,
  monthsSooner: 4,
};
const calm = {
  day: 17,
  daysInMonth: 31,
  leftMinor: 11_170_000,
  usualRestMinor: 4_100_000,
  goal: lift,
};
const plain = (node: Element) => node.textContent!.replace(/\u00a0/g, ' ');
const show = (value: CoachCategoryResponse, leftMinor: number | null = 11_170_000) =>
  render(
    <MemoryRouter>
      <CoachCategoryCard high={value} leftMinor={leftMinor} goals={[sea]} onNotNow={() => {}} />
    </MemoryRouter>,
  );

beforeEach(() => {
  auth.authedSend.mockReset();
  auth.authedGet.mockReset();
  localStorage.clear();
});
afterEach(cleanup);

describe('CoachCategoryCard', () => {
  it('names the category, where it is heading, and sets the limit with one tap', async () => {
    show(high);
    const text = plain(screen.getByTestId('coach-category'));
    expect(text).toContain('Restaurants is MKD 3,600 above your usual');
    expect(text).toMatch(/MKD 13,900 so far\. By .*17.* it is usually MKD 10,300\./);
    expect(text).toContain('you end at MKD 22,400 instead of MKD 18,800');
    expect(text).toContain('5 months instead of 6');
    expect(text).toContain('In total, MKD 111,700 is left');
    auth.authedSend.mockResolvedValue({});
    await userEvent.click(screen.getByRole('button', { name: /^Set limit to/ }));
    expect(auth.authedSend).toHaveBeenCalledWith(
      'PUT',
      expect.stringContaining('/spending/r/limit'),
      { limitMinor: 1_500_000 },
    );
  });

  it('says what is left a week once there is a limit', () => {
    show({
      ...high,
      category: { ...high.category, limitMinor: 1_500_000, limitState: 'heading' },
      suggestedLimitMinor: null,
    });
    const text = plain(screen.getByTestId('coach-category'));
    expect(text).toContain('Restaurants: MKD 1,100 left for 14 days');
    expect(text).toContain('about MKD 550 a week');
    expect(screen.getByRole('link', { name: 'See Restaurants' }).getAttribute('href')).toBe(
      '/spending/r',
    );
  });

  it('says nothing about the total while it is not known, and admits when it is over', () => {
    show(high, null);
    expect(plain(screen.getByTestId('coach-category'))).not.toContain('In total');
    cleanup();
    show(high, -500_000);
    expect(plain(screen.getByTestId('coach-category'))).toContain('you are MKD 5,000 over');
  });
});

describe('when nothing is too high', () => {
  it('compares what is left with a usual rest of the month', () => {
    render(<CoachCalmCard calm={calm} onNotNow={() => {}} />);
    const text = plain(screen.getByTestId('coach-calm'));
    expect(text).toContain('Everything is as usual');
    expect(text).toContain('MKD 111,700 is left for the other 14 days');
    expect(text).toContain('about MKD 41,000');
    expect(screen.getByRole('button', { name: /Put .*70,000 aside/ })).toBeTruthy();
  });

  it('shows on Home only what is not there already', async () => {
    const strip = async (answer: object) => {
      auth.authedGet.mockResolvedValue(answer);
      const { container } = render(
        <MemoryRouter>
          <CoachNoteStrip enabled />
        </MemoryRouter>,
      );
      await vi.waitFor(() => expect(auth.authedGet).toHaveBeenCalled());
      await Promise.resolve();
      return container;
    };
    await strip({ calm });
    expect(plain(await screen.findByTestId('coach-strip'))).toContain('4 months closer');
    cleanup();
    expect((await strip({ category: high })).textContent).toBe('');
    cleanup();
    expect((await strip({ calm: { ...calm, goal: null } })).textContent).toBe('');
  });
});

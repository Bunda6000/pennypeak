import type { HealthScoreResponse } from '@pennypeak/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HealthScoreCard } from './HealthScoreCard';

const auth = vi.hoisted(() => ({ authedGet: vi.fn() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const factor = (key: HealthScoreResponse['factors'][number]['key'], score: number) => ({
  key,
  score,
  weight: 50,
  detail: `detail of ${key}`,
  tip: `tip for ${key}`,
  params: { percent: 4, incomeMinor: 14_400_000, spentMinor: 13_824_000, months: 6, covered: 2.4 },
});

const renderCard = () =>
  render(
    <MemoryRouter>
      <HealthScoreCard />
    </MemoryRouter>,
  );

describe('HealthScoreCard', () => {
  it('shows the score, what to improve and the calculation', async () => {
    const savings = factor('savings_rate', 20);
    auth.authedGet.mockResolvedValue({
      score: 60,
      label: 'good',
      months: ['2026-10'],
      factors: [savings, factor('spending_ratio', 100)],
      improvements: [savings],
      nextStep: null,
      readyOn: null,
      savedMinor: 0,
    } satisfies HealthScoreResponse);
    renderCard();
    expect(await screen.findByLabelText('Score 60 of 100')).toBeTruthy();
    expect(screen.getByText(/Good/)).toBeTruthy();
    // Worded on the screen from the numbers, in whole currency units (they arrive in hundredths).
    expect(screen.getByText(/Move money to savings on payday/)).toBeTruthy();
    expect(screen.getByText(/income MKD 144,000, spent MKD 138,240/)).toBeTruthy();
    expect(screen.getByText(/You spent 4% of your income/)).toBeTruthy();
  });

  it('asks for income when there is no score yet', async () => {
    auth.authedGet.mockResolvedValue({
      score: null,
      label: null,
      months: [],
      factors: [],
      improvements: [],
      nextStep: null,
      readyOn: null,
      savedMinor: 0,
    });
    renderCard();
    expect(await screen.findByText('Add your income to see your score.')).toBeTruthy();
    // The coin is there from the start, with a dash until there is something to score.
    expect(screen.getByTestId('health-medallion').textContent).toBe('\u2013');
  });

  it('stays out of the way when it cannot load', async () => {
    auth.authedGet.mockRejectedValue(new Error('down'));
    const { container } = renderCard();
    await Promise.resolve();
    expect(container.textContent).toBe('');
  });

  const withStep = (points: number) =>
    ({
      score: 60,
      label: 'good',
      months: ['2026-10'],
      factors: [factor('emergency_fund', 20)],
      improvements: [],
      nextStep: { kind: 'emergency_fund', amountMinor: 615_000, points },
      readyOn: null,
      savedMinor: 0,
    }) satisfies HealthScoreResponse;

  it('shows the next step with the amount, the points and a way to the goals', async () => {
    auth.authedGet.mockResolvedValue(withStep(4));
    renderCard();
    const step = await screen.findByTestId('next-step');
    expect(step.textContent).toContain('Move MKD 6,150 to your emergency fund for +4 points.');
    expect(screen.getByRole('link', { name: 'Open goals' }).getAttribute('href')).toBe('/goals');
  });

  it('says "point" for a single point and has no card without a step', async () => {
    auth.authedGet.mockResolvedValue(withStep(1));
    const { unmount } = renderCard();
    expect((await screen.findByTestId('next-step')).textContent).toContain('+1 point.');
    unmount();
    auth.authedGet.mockResolvedValue({ ...withStep(1), nextStep: null });
    renderCard();
    await screen.findByLabelText('Score 60 of 100');
    expect(screen.queryByTestId('next-step')).toBeNull();
  });

  it('says what is known and when there can be a score, instead of guessing one', async () => {
    auth.authedGet.mockImplementation(async (path: string) =>
      path === '/health-score'
        ? {
            score: null,
            label: null,
            months: [],
            factors: [],
            improvements: [],
            nextStep: null,
            readyOn: '2027-02-01',
            savedMinor: 0,
          }
        : {
            incomeMinor: 18_000_000,
            billsPaidMinor: 0,
            billsToPayMinor: 452_000,
            spending: { known: 'unknown', entryDays: 0, neededDays: 5, quietDays: null },
          },
    );
    renderCard();
    expect(await screen.findByText('No score yet')).toBeTruthy();
    expect(screen.getByText(/Ready on (1 February|February 1)/)).toBeTruthy();
    expect((await screen.findByText('Everyday spending')).nextSibling?.textContent).toBe('Not yet');
    expect(screen.getByText('Income').nextSibling?.textContent).toBe('Known');
  });
});

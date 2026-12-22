import type { SavingsIdeaResponse } from '@pennypeak/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetLanguage, setLanguage } from '../../i18n/language';
import { CoachPage } from './CoachPage';

const auth = vi.hoisted(() => ({
  authedGet: vi.fn(),
  authedSend: vi.fn(),
  state: { status: 'authenticated', user: { displayName: 'Filip', email: 'f@example.com' } },
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));
// The forecast has its own tests.
vi.mock('../forecast/ForecastSection', () => ({ ForecastSection: () => <p>Forecast</p> }));

const idea = (over: Partial<SavingsIdeaResponse> = {}): SavingsIdeaResponse => ({
  id: 'i1',
  kind: 'trim',
  categoryId: 'c1',
  categoryName: 'Restaurants',
  title: 'Spend MKD 1,500 less on Restaurants',
  why: 'Restaurants is 15% of your spending.',
  method: '15% of 10,000 = 1,500 a month',
  params: {},
  monthlyImpactMinor: 150_000,
  yearlyImpactMinor: 1_800_000,
  ...over,
});

let serverDismissed: string[] = [];

const goals = [
  {
    id: 'g1',
    name: 'Car',
    kind: 'target',
    priority: 1,
    archived: false,
    targetMinor: 6_000_000,
    targetMonth: null,
    monthlyMinor: 300_000,
    savedMinor: 0,
    remainingMinor: 6_000_000,
    progress: 0,
    monthsLeft: null,
    requiredMonthlyMinor: null,
    paceMinor: 300_000,
    completionMonth: '2028-07',
    achievability: null,
    status: 'on_track',
  },
];
const health = {
  score: 60,
  label: 'good',
  months: ['2026-10'],
  factors: [],
  improvements: [
    { key: 'spending_ratio', score: 20, weight: 20, detail: '', tip: '', params: { percent: 96 } },
  ],
  nextStep: null,
};

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/coach']}>
      <CoachPage />
    </MemoryRouter>,
  );

beforeEach(() => {
  serverDismissed = [];
  auth.authedGet.mockImplementation(async (path: string) =>
    path === '/coach/note'
      ? { note: null }
      : path === '/coach/dismissed-ideas'
        ? { ids: serverDismissed }
        : path === '/goals'
          ? { goals }
          : path === '/health-score'
            ? health
            : {
                level: 'balanced',
                counts: { fewer: 1, balanced: 2, more: 3 },
                trimStartMinor: { fewer: 12_800, balanced: 8_000, more: 4_800 },
                months: ['2026-10'],
                ideas: [
                  idea(),
                  idea({ id: 'i2', categoryId: 'c2', title: 'Groceries are rising' }),
                ],
                totalMonthlyMinor: 300_000,
                totalYearlyMinor: 3_600_000,
              },
  );
  auth.authedSend.mockResolvedValue({
    answer: 'Start with Restaurants.',
    why: 'Because.',
    facts: [],
    provider: 'rules',
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

const openIdea = async (name: RegExp) =>
  userEvent.click(await screen.findByRole('button', { name, expanded: false }));

describe('CoachPage', () => {
  it('lists the ideas, the one worth most first, and opens one in place', async () => {
    renderPage();
    const first = await screen.findByRole('button', { name: /^Biggest opportunity/ });
    expect(first.textContent).toContain('Spend MKD 1,500 less on Restaurants');
    expect(screen.queryByText(/15% of 10,000/)).toBeNull();
    await userEvent.click(first);
    expect(screen.getByText(/15% of 10,000 = 1,500 a month/)).toBeTruthy();
    expect(screen.getByText('Groceries are rising')).toBeTruthy();
  });

  it('works out a smaller or bigger cut while the slider moves, without asking the server', async () => {
    renderPage();
    await openIdea(/^Biggest opportunity/);
    const asked = auth.authedGet.mock.calls.length;
    expect(screen.getByText('MKD 18,000')).toBeTruthy(); // 1,500 × 12
    fireEvent.change(screen.getByRole('slider'), { target: { value: '300000' } });
    expect(screen.getByText('MKD 36,000')).toBeTruthy(); // 3,000 × 12
    expect(screen.getByText('Car reached')).toBeTruthy();
    expect(auth.authedGet.mock.calls.length).toBe(asked);
    expect(auth.authedSend).not.toHaveBeenCalled();
  });

  it('links to the idea settings with the current level', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: 'Tune ideas · Balanced' });
    expect(link.getAttribute('href')).toBe('/settings#coach-ideas');
  });

  it('hides an idea with "Not now" and remembers it', async () => {
    renderPage();
    await openIdea(/^Groceries are rising/);
    await userEvent.click(
      screen.getByRole('button', { name: 'Hide “Groceries are rising” for now' }),
    );
    expect(screen.queryByText('Groceries are rising')).toBeNull();
    expect(JSON.parse(localStorage.getItem('pennypeak.dismissedIdeas')!)).toEqual(['i2']);
  });

  it('tells the server about "Not now", and brings it back on Undo', async () => {
    renderPage();
    await openIdea(/^Groceries are rising/);
    await userEvent.click(
      screen.getByRole('button', { name: 'Hide “Groceries are rising” for now' }),
    );
    expect(auth.authedSend).toHaveBeenCalledWith('PUT', '/coach/dismissed-ideas', { ids: ['i2'] });
    await userEvent.click(await screen.findByRole('button', { name: /undo/i }));
    expect(auth.authedSend).toHaveBeenCalledWith('DELETE', '/coach/dismissed-ideas', {
      ids: ['i2'],
    });
    expect(await screen.findByText('Groceries are rising')).toBeTruthy();
  });

  it('hides what another device put aside', async () => {
    serverDismissed = ['i2'];
    renderPage();
    await screen.findByRole('button', { name: /^Biggest opportunity/ });
    await waitFor(() => expect(screen.queryByText('Groceries are rising')).toBeNull());
    expect(JSON.parse(localStorage.getItem('pennypeak.dismissedIdeas')!)).toEqual(['i2']);
  });

  it('sends up what only this device had put aside', async () => {
    localStorage.setItem('pennypeak.dismissedIdeas', JSON.stringify(['i2']));
    renderPage();
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith('PUT', '/coach/dismissed-ideas', {
        ids: ['i2'],
      }),
    );
  });

  it('says so when every idea is hidden', async () => {
    localStorage.setItem('pennypeak.dismissedIdeas', JSON.stringify(['i1', 'i2']));
    renderPage();
    expect(await screen.findByText(/No ideas left for now/)).toBeTruthy();
  });

  it('answers questions from the person’s own numbers, with no box to type in', async () => {
    renderPage();
    await screen.findByRole('button', { name: /^Biggest opportunity/ });
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Will I reach my goals?' }));
    expect(screen.getByText(/^Car: /).textContent).toMatch(/MKD\s3,000/);
    await userEvent.click(
      screen.getByRole('button', { name: 'How is my financial health score?' }),
    );
    expect(await screen.findByText('Score 60 of 100')).toBeTruthy();
    expect(screen.getByText(/You spent 96% of your income/)).toBeTruthy();
    expect(auth.authedSend).not.toHaveBeenCalled();
  });

  it('answers in the language of the app', async () => {
    setLanguage('mk');
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Дали ќе ги постигнам целите?' }),
    );
    expect((await screen.findByText(/^Car: /)).textContent).toMatch(/[а-ш]/);
    resetLanguage();
  });
});

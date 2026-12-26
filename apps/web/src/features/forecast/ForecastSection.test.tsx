import type { ForecastResponse, ScenarioResponse } from '@pennypeak/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ForecastSection } from './ForecastSection';

const auth = vi.hoisted(() => ({ authedGet: vi.fn(), authedSend: vi.fn() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

const totals = (net: number, end: number | null) => ({
  months: [
    {
      month: '2026-11',
      incomeMinor: 10_000_000,
      expensesMinor: 4_000_000,
      netMinor: 6_000_000,
      cumulativeNetMinor: 6_000_000,
      balanceMinor: end,
    },
  ],
  totalIncomeMinor: 10_000_000,
  totalExpensesMinor: 4_000_000,
  totalNetMinor: net,
  endBalanceMinor: end,
  averageNetMinor: net,
});

const forecast: ForecastResponse = {
  basedOnMonths: ['2026-10'],
  usualExpensesMinor: 4_000_000,
  startingBalanceMinor: null,
  startingBalanceFrom: null,
  forecast: totals(720_000, null),
  readyOn: null,
};

beforeEach(() => {
  auth.authedGet.mockImplementation(async (path: string) =>
    path.startsWith('/categories')
      ? {
          groups: [
            {
              id: 'g',
              name: 'Food',
              archived: false,
              categories: [
                { id: 'c1', groupId: 'g', name: 'Restaurants', archived: false },
                { id: 'c2', groupId: 'g', name: 'Groceries', archived: false },
              ],
            },
          ],
        }
      : path.startsWith('/insights/ideas')
        ? {
            months: ['2026-10'],
            totalMonthlyMinor: 150_000,
            totalYearlyMinor: 1_800_000,
            ideas: [
              {
                id: 'trim:c1',
                kind: 'trim',
                categoryId: 'c1',
                categoryName: 'Restaurants',
                title: 'Spend MKD 1,500 less a month on Restaurants',
                why: 'You spend about MKD 10,000 a month on Restaurants.',
                method: '15% of 10,000 = 1,500 a month; × 12 = 18,000 a year.',
                monthlyImpactMinor: 150_000,
                yearlyImpactMinor: 1_800_000,
              },
            ],
          }
        : forecast,
  );
});
afterEach(() => {
  localStorage.clear();
  cleanup();
  vi.clearAllMocks();
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <ForecastSection />
    </MemoryRouter>,
  );

/** The what-if opens in place under the forecast. */
const openWhatIf = async () =>
  userEvent.click(
    await screen.findByRole('button', { name: 'What if income or spending changes?' }),
  );

describe('ForecastSection', () => {
  it('says what the forecast is built on and reloads for another horizon', async () => {
    renderPage();
    expect(await screen.findByText(/you will have put aside/)).toBeTruthy();
    expect(screen.getByText(/usual MKD 40,000 a month/)).toBeTruthy();
    expect(screen.getByText(/Save a balance check-in/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: '24 months' }));
    await waitFor(() => expect(auth.authedGet).toHaveBeenCalledWith('/forecast?months=24'));
  });

  it('sends a what-if and shows the calculation, goals and score', async () => {
    const scenario: ScenarioResponse = {
      basedOnMonths: ['2026-10'],
      usualExpensesMinor: 4_000_000,
      startingBalanceMinor: null,
      startingBalanceFrom: null,
      baseline: totals(720_000, null),
      scenario: totals(756_000, null),
      extraSavedMinor: 3_600_000,
      extraPerMonthMinor: 300_000,
      cuts: [
        {
          categoryId: 'c1',
          categoryName: 'Restaurants',
          reduceMinor: 300_000,
          usualMinor: 1_000_000,
        },
      ],
      goals: [
        {
          goalId: 'g1',
          name: 'Car',
          baselineCompletionMonth: '2027-10',
          scenarioCompletionMonth: '2027-07',
          monthsSooner: 3,
        },
      ],
      healthBefore: {
        score: 60,
        label: 'good',
        months: [],
        factors: [],
        improvements: [],
        nextStep: null,
        readyOn: null,
        savedMinor: 0,
      },
      healthAfter: {
        score: 66,
        label: 'good',
        months: [],
        factors: [],
        improvements: [],
        nextStep: null,
        readyOn: null,
        savedMinor: 0,
      },
    };
    auth.authedSend.mockResolvedValue(scenario);
    renderPage();
    await openWhatIf();
    await userEvent.selectOptions(await screen.findByLabelText('Spend less on'), 'Restaurants');
    await userEvent.type(screen.getByLabelText('By (MKD a month)'), '3000');
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));

    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith('POST', '/forecast/scenario', {
        months: 12,
        cuts: [{ categoryId: 'c1', reduceMinor: 300_000 }],
      }),
    );
    expect(
      await screen.findByText(/MKD 3,000 more each month × 12 months = MKD 36,000/),
    ).toBeTruthy();
    expect(screen.getByText(/MKD 36,000 a year/)).toBeTruthy();
    expect(screen.getByText(/3 months sooner/)).toBeTruthy();
    expect(screen.getByText(/Financial health score: 60/)).toBeTruthy();
  });

  it('checks the typed numbers before asking', async () => {
    renderPage();
    await openWhatIf();
    await userEvent.type(screen.getByLabelText(/My spending changes by/), 'lots');
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/as an amount/);
    expect(auth.authedSend).not.toHaveBeenCalled();
  });

  it('cuts several categories at once', async () => {
    renderPage();
    await openWhatIf();
    await screen.findByRole('option', { name: 'Restaurants' });
    await userEvent.selectOptions(await screen.findByLabelText('Spend less on'), 'Restaurants');
    await userEvent.type(screen.getByLabelText('By (MKD a month)'), '3000');
    await userEvent.click(screen.getByRole('button', { name: '+ Add another category' }));
    await userEvent.selectOptions(screen.getByLabelText('Spend less on (2)'), 'Groceries');
    await userEvent.type(screen.getByLabelText('By (2)'), '1000');
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith(
        'POST',
        '/forecast/scenario',
        expect.objectContaining({
          cuts: [
            { categoryId: 'c1', reduceMinor: 300_000 },
            { categoryId: 'c2', reduceMinor: 100_000 },
          ],
        }),
      ),
    );
  });

  it('makes no forecast before a whole month of spending is known', async () => {
    auth.authedGet.mockResolvedValue({ ...forecast, forecast: null, readyOn: '2027-02-01' });
    renderPage();
    expect(await screen.findByText(/^Ready on/)).toBeTruthy();
    expect(screen.queryByText(/you will have put aside/)).toBeNull();
    expect(screen.queryByRole('button', { name: '12 months' })).toBeNull();
    expect(screen.queryByRole('button', { name: /What if/ })).toBeNull();
  });
});

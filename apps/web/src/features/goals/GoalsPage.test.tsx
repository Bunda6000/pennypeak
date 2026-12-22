import type { GoalResponse } from '@pennypeak/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoalsPage } from './GoalsPage';

const auth = vi.hoisted(() => ({ authedGet: vi.fn(), authedSend: vi.fn() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

const goal = (over: Partial<GoalResponse> = {}): GoalResponse => ({
  id: 'g1',
  name: 'Car',
  kind: 'target_date',
  priority: 2,
  archived: false,
  targetMinor: 12_000_000,
  targetMonth: '2027-10',
  monthlyMinor: null,
  savedMinor: 2_400_000,
  remainingMinor: 9_600_000,
  progress: 0.2,
  monthsLeft: 12,
  requiredMonthlyMinor: 800_000,
  paceMinor: 400_000,
  completionMonth: '2028-10',
  achievability: 50,
  status: 'behind',
  ...over,
});

beforeEach(() => {
  auth.authedGet.mockResolvedValue({ goals: [goal()] });
  auth.authedSend.mockResolvedValue({});
});
afterEach(() => {
  localStorage.clear();
  cleanup();
  vi.clearAllMocks();
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <GoalsPage />
    </MemoryRouter>,
  );

/** A goal shows what can be done with it once it is tapped. */
const openCar = async () =>
  userEvent.click(await screen.findByRole('button', { name: /^Car/, expanded: false }));

describe('GoalsPage', () => {
  it('shows progress with the calculation behind it', async () => {
    renderPage();
    expect(await screen.findByText('Car')).toBeTruthy();
    expect(screen.getByText('Behind')).toBeTruthy();
    expect(
      screen.getByRole('progressbar', { name: 'Car progress' }).getAttribute('aria-valuenow'),
    ).toBe('20');
    await openCar();
    expect(screen.getByText(/you need MKD 8,000 a month/)).toBeTruthy();
    expect(screen.getByText(/Chance of meeting the date: 50%/)).toBeTruthy();
  });

  it('adds money and reloads', async () => {
    renderPage();
    await openCar();
    await userEvent.type(screen.getByLabelText('Amount for Car'), '5000');
    await userEvent.click(screen.getByRole('button', { name: 'Add money to Car' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith('POST', '/goals/g1/contributions', {
        amountMinor: 500_000,
        occurredOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      }),
    );
    await waitFor(() => expect(auth.authedGet).toHaveBeenCalledTimes(2));
  });

  it('takes money out as a negative amount', async () => {
    renderPage();
    await openCar();
    await userEvent.type(screen.getByLabelText('Amount for Car'), '1000');
    await userEvent.click(screen.getByRole('button', { name: 'Take money out of Car' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith(
        'POST',
        '/goals/g1/contributions',
        expect.objectContaining({ amountMinor: -100_000 }),
      ),
    );
  });

  it('creates a goal that has a date', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: '+ New goal' }));
    await userEvent.type(screen.getByLabelText('Goal name'), 'Holiday');
    await userEvent.type(screen.getByLabelText('Target (MKD)'), '60000');
    await userEvent.type(screen.getByLabelText('Reach it by (month)'), '2027-06');
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith('POST', '/goals', {
        kind: 'target_date',
        name: 'Holiday',
        priority: 2,
        targetMinor: 6_000_000,
        targetMonth: '2027-06',
      }),
    );
  });

  it('summarises saved money and pace across active goals', async () => {
    auth.authedGet.mockResolvedValue({
      goals: [
        goal(),
        goal({ id: 'g2', name: 'Fund', savedMinor: 600_000, paceMinor: 100_000 }),
        goal({ id: 'g3', name: 'Old', archived: true, savedMinor: 9_900_000, paceMinor: 900_000 }),
      ],
    });
    renderPage();
    const text = (await screen.findByTestId('goals-summary')).textContent;
    expect(text).toMatch(/MKD\u00a030,000 saved across 2 goals/);
    expect(text).toMatch(/about MKD\u00a05,000 a month/);
  });

  it('picks the kind of goal from cards, and shows the fields for it', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: '+ New goal' }));
    expect(screen.getByLabelText('Reach it by (month)')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /A fixed amount every month/ }));
    expect(screen.queryByLabelText('Reach it by (month)')).toBeNull();
    expect(screen.getByLabelText('Every month (MKD)')).toBeTruthy();
  });

  it('shows the error from the server', async () => {
    const { ApiError } = await import('../../api/client');
    auth.authedSend.mockRejectedValueOnce(
      new ApiError(400, 'VALIDATION_FAILED', 'Some fields are invalid.', {
        amountMinor: 'You cannot take out more than is saved',
      }),
    );
    renderPage();
    await openCar();
    await userEvent.type(screen.getByLabelText('Amount for Car'), '999');
    await userEvent.click(screen.getByRole('button', { name: 'Take money out of Car' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/more than is saved/);
  });

  it('archives a goal', async () => {
    renderPage();
    await openCar();
    await userEvent.click(screen.getByRole('button', { name: 'Archive Car' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith('PATCH', '/goals/g1', { archived: true }),
    );
  });
});

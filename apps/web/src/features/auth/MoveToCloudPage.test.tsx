import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';

const cloudApi = vi.fn();
const adoptCloudSession = vi.fn();
const deviceWipe = vi.fn(async () => undefined);
const backup = { format: 'pennypeak-backup', user: { baseCurrency: 'EUR' }, tables: {} };

vi.mock('../../api/client', async (original) => ({
  ...(await original<typeof import('../../api/client')>()),
  cloudApi: (...args: unknown[]) => cloudApi(...args),
}));
vi.mock('../../device/deviceClient', () => ({
  deviceExport: async () => backup,
  deviceWipe: () => deviceWipe(),
}));
vi.mock('./AuthContext', () => ({
  useAuth: () => ({ mode: 'device', adoptCloudSession }),
}));

import { MoveToCloudPage } from './MoveToCloudPage';

const SESSION = { accessToken: 'tok-1', user: { id: 'u1', email: 'a@b.co' } };
const calls = () => cloudApi.mock.calls.map((c) => `${c[0]} ${c[1]}`);

beforeEach(() => {
  cloudApi.mockReset();
  cloudApi.mockResolvedValue(null);
  adoptCloudSession.mockReset();
  deviceWipe.mockClear();
});
afterEach(cleanup);

async function signIn() {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <MoveToCloudPage />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole('radio', { name: 'I have an account' }));
  await user.type(screen.getByLabelText('Email'), 'a@b.co');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-9');
  await user.click(screen.getByRole('button', { name: 'Move my data' }));
  return user;
}

describe('moving device data to the cloud', () => {
  it('copies into an empty account and switches to it', async () => {
    cloudApi.mockResolvedValueOnce(SESSION).mockResolvedValueOnce({ rows: 3, skipped: 0 });
    await signIn();
    await waitFor(() => expect(adoptCloudSession).toHaveBeenCalledWith(SESSION));
    expect(calls()).toEqual(['POST /auth/login', 'POST /backup']);
    expect(deviceWipe).toHaveBeenCalled();
  });

  it('asks what to do when the account has data, and keeps it signed in meanwhile', async () => {
    cloudApi
      .mockResolvedValueOnce(SESSION)
      .mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'This account already has data.'));
    await signIn();
    expect(await screen.findByText(/already has data/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add to that account' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move my data' })).toBeNull();
    // Not signed out, and nothing erased from the device yet.
    expect(calls()).toEqual(['POST /auth/login', 'POST /backup']);
    expect(deviceWipe).not.toHaveBeenCalled();
    expect(adoptCloudSession).not.toHaveBeenCalled();
  });

  it('adds the device data to that account when asked, then switches to it', async () => {
    cloudApi
      .mockResolvedValueOnce(SESSION)
      .mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'x'))
      .mockResolvedValueOnce({ rows: 2, skipped: 5 });
    const user = await signIn();
    await user.click(await screen.findByRole('button', { name: 'Add to that account' }));
    await waitFor(() => expect(adoptCloudSession).toHaveBeenCalledWith(SESSION));
    expect(calls()).toEqual(['POST /auth/login', 'POST /backup', 'POST /backup?mode=merge']);
    expect(cloudApi.mock.calls[2]?.[3]).toBe('tok-1');
    expect(deviceWipe).toHaveBeenCalled();
  });

  it('keeps the device data and says why when the merge is refused', async () => {
    cloudApi
      .mockResolvedValueOnce(SESSION)
      .mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'x'))
      .mockRejectedValueOnce(
        new ApiError(400, 'VALIDATION_FAILED', 'This backup is in EUR and this account uses MKD.'),
      );
    const user = await signIn();
    await user.click(await screen.findByRole('button', { name: 'Add to that account' }));
    expect(await screen.findByText(/uses MKD/)).toBeTruthy();
    expect(deviceWipe).not.toHaveBeenCalled();
    expect(adoptCloudSession).not.toHaveBeenCalled();
  });

  it('signs that account out when the person picks another one', async () => {
    cloudApi
      .mockResolvedValueOnce(SESSION)
      .mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'x'))
      .mockResolvedValueOnce(null);
    const user = await signIn();
    await user.click(await screen.findByRole('button', { name: 'Use another account' }));
    await waitFor(() => expect(calls()).toContain('POST /auth/logout'));
    expect(screen.getByRole('button', { name: 'Move my data' })).toBeTruthy();
  });
});

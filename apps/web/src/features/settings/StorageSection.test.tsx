import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';

const deviceImport = vi.fn();
const deviceWipe = vi.fn(async () => undefined);
const adoptDevice = vi.fn(async () => undefined);
const cloudCopy = { format: 'pennypeak-backup', user: { baseCurrency: 'EUR' }, tables: {} };

vi.mock('../../device/deviceClient', () => ({
  deviceExport: async () => cloudCopy,
  deviceImport: (...args: unknown[]) => deviceImport(...args),
  deviceWipe: () => deviceWipe(),
}));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    mode: 'cloud',
    state: { status: 'authenticated', accessToken: 'tok' },
    authedGet: async () => cloudCopy,
    adoptDevice: () => adoptDevice(),
  }),
}));

import { StorageSection } from './StorageSection';

beforeEach(() => {
  deviceImport.mockReset();
  deviceWipe.mockClear();
  adoptDevice.mockClear();
});
afterEach(cleanup);

async function openAndMove() {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <StorageSection />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole('button', { name: 'Move my data to this device' }));
  await user.click(screen.getByRole('button', { name: 'Move' }));
  return user;
}

describe('moving cloud data to this device', () => {
  it('moves straight in when the device is empty', async () => {
    deviceImport.mockResolvedValue({ rows: 4, skipped: 0 });
    await openAndMove();
    await waitFor(() => expect(adoptDevice).toHaveBeenCalled());
    expect(deviceImport).toHaveBeenCalledWith(cloudCopy, 'restore');
    expect(deviceWipe).not.toHaveBeenCalled();
  });

  it('offers to add to what the device has, or to replace it, and waits for a choice', async () => {
    deviceImport.mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'has data'));
    await openAndMove();
    expect(await screen.findByRole('radio', { name: /Add the cloud data/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Replace what is on this device/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move' }).hasAttribute('disabled')).toBe(true);
    expect(adoptDevice).not.toHaveBeenCalled();
  });

  it('adds the cloud data to the device data when that is chosen, without erasing anything', async () => {
    deviceImport
      .mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'has data'))
      .mockResolvedValueOnce({ rows: 2, skipped: 6 });
    const user = await openAndMove();
    await user.click(await screen.findByRole('radio', { name: /Add the cloud data/ }));
    await user.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(adoptDevice).toHaveBeenCalled());
    expect(deviceImport).toHaveBeenLastCalledWith(cloudCopy, 'merge');
    expect(deviceWipe).not.toHaveBeenCalled();
  });

  it('erases the device first only when replacing is chosen', async () => {
    deviceImport
      .mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'has data'))
      .mockResolvedValueOnce({ rows: 9, skipped: 0 });
    const user = await openAndMove();
    await user.click(await screen.findByRole('radio', { name: /Replace what is on this device/ }));
    await user.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(adoptDevice).toHaveBeenCalled());
    expect(deviceWipe).toHaveBeenCalledTimes(1);
    expect(deviceImport).toHaveBeenLastCalledWith(cloudCopy, 'restore');
  });
});

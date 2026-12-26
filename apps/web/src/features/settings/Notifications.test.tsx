import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Notifications } from './Notifications';

const auth = vi.hoisted(() => ({ authedGet: vi.fn(), authedSend: vi.fn() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

const subscription = {
  endpoint: 'https://push.example/abc',
  toJSON: () => ({ endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } }),
  unsubscribe: vi.fn().mockResolvedValue(true),
};
const pushManager = {
  getSubscription: vi.fn(),
  subscribe: vi.fn(),
};

function installBrowser(permission: NotificationPermission = 'granted') {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      ready: Promise.resolve({ pushManager }),
      getRegistration: async () => ({ pushManager }),
    },
  });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { requestPermission: vi.fn().mockResolvedValue(permission) });
}

beforeEach(() => {
  pushManager.getSubscription.mockResolvedValue(null);
  pushManager.subscribe.mockResolvedValue(subscription);
  auth.authedSend.mockResolvedValue(null);
  installBrowser();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Notifications', () => {
  it('shows nothing while the server has no VAPID key', async () => {
    auth.authedGet.mockResolvedValue({ publicKey: null, subscribed: false });
    const { container } = render(<Notifications />);
    await waitFor(() => expect(auth.authedGet).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('turns notifications on: permission, subscribe, tell the server with the language', async () => {
    auth.authedGet.mockResolvedValue({ publicKey: 'AQID', subscribed: false });
    render(<Notifications />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith('POST', '/push/subscriptions', {
        endpoint: 'https://push.example/abc',
        keys: { p256dh: 'p', auth: 'a' },
        language: 'en',
        timeZone: expect.any(String),
      }),
    );
    expect(pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true }),
    );
    expect(await screen.findByRole('button', { name: 'Turn off notifications' })).toBeTruthy();
    expect(screen.getByText('Notifications are on for this device.')).toBeTruthy();
  });

  it('says so when the phone does not allow notifications, and subscribes to nothing', async () => {
    installBrowser('denied');
    auth.authedGet.mockResolvedValue({ publicKey: 'AQID', subscribed: false });
    render(<Notifications />);
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect((await screen.findByRole('alert')).textContent).toContain('did not allow');
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(auth.authedSend).not.toHaveBeenCalled();
  });

  it('lets the person choose which ones, and puts a switch back when saving fails', async () => {
    pushManager.getSubscription.mockResolvedValue(subscription);
    const kinds = { newBills: true, dueSoon: true, coachNotes: true };
    auth.authedGet.mockResolvedValue({ publicKey: 'AQID', subscribed: true, kinds });
    render(<Notifications />);
    const coach = await screen.findByRole('switch', { name: /Coach notes/ });
    await userEvent.click(coach);
    expect(auth.authedSend).toHaveBeenCalledWith('PUT', '/push/kinds', {
      ...kinds,
      coachNotes: false,
    });
    expect(coach.getAttribute('aria-checked')).toBe('false');
    auth.authedSend.mockRejectedValueOnce(new Error('offline'));
    await userEvent.click(screen.getByRole('switch', { name: /New bills/ }));
    await screen.findByRole('alert');
    expect(screen.getByRole('switch', { name: /New bills/ }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('turns them off on the server and the device, and can send a test while on', async () => {
    pushManager.getSubscription.mockResolvedValue(subscription);
    auth.authedGet.mockResolvedValue({ publicKey: 'AQID', subscribed: true });
    auth.authedSend.mockImplementation(async (_m: string, path: string) =>
      path === '/push/test' ? { delivered: 1 } : null,
    );
    render(<Notifications />);
    await userEvent.click(await screen.findByRole('button', { name: 'Send a test' }));
    expect(await screen.findByText(/Test sent/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Turn off notifications' }));
    await waitFor(() =>
      expect(auth.authedSend).toHaveBeenCalledWith('DELETE', '/push/subscriptions', {
        endpoint: 'https://push.example/abc',
      }),
    );
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Turn on notifications' })).toBeTruthy();
  });

  it('explains when this browser cannot show notifications', async () => {
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: undefined });
    auth.authedGet.mockResolvedValue({ publicKey: 'AQID', subscribed: false });
    render(<Notifications />);
    expect(await screen.findByText(/cannot show notifications/)).toBeTruthy();
  });
});

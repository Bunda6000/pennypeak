import { act, cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { errorKey } from '../api/errorMessage';
import { AuthProvider } from '../features/auth/AuthContext';
import { mockApi, session, unauthorized } from '../testing/mock-api';
import { routes } from '../routes';
import { LoadingStatus } from './LoadingStatus';
import { OfflineBanner } from './OfflineBanner';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

describe('error classification', () => {
  it('names no connection, timeout, permission, rate limit and server faults', () => {
    expect(errorKey(new ApiError(0, 'NETWORK_ERROR', ''))).toBe('error.network');
    expect(errorKey(new ApiError(0, 'TIMEOUT', ''))).toBe('error.timeout');
    expect(errorKey(new ApiError(403, 'FORBIDDEN', ''))).toBe('error.forbidden');
    expect(errorKey(new ApiError(429, 'RATE', ''))).toBe('error.rateLimited');
    expect(errorKey(new ApiError(503, 'HTTP_503', ''))).toBe('error.server');
    expect(errorKey(new ApiError(400, 'VALIDATION', ''))).toBeNull();
  });
});

describe('offline banner', () => {
  it('appears when the connection drops and goes when it returns', () => {
    render(<OfflineBanner />);
    expect(screen.queryByRole('status')).toBeNull();
    act(() => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByRole('status').textContent).toMatch(/offline/i);
    act(() => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('stays hidden when the data lives on this device, where everything works offline', () => {
    window.localStorage.setItem('pennypeak.storage', 'device');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<OfflineBanner />);
    expect(screen.queryByRole('status')).toBeNull();
    window.localStorage.removeItem('pennypeak.storage');
  });
});

describe('slow loading', () => {
  it('adds a reassurance after several seconds', () => {
    vi.useFakeTimers();
    render(<LoadingStatus />);
    expect(screen.queryByText(/longer than usual/)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(6100);
    });
    expect(screen.getByText(/longer than usual/)).toBeTruthy();
  });
});

describe('unknown address', () => {
  it('shows the not-found page', async () => {
    mockApi({ 'POST /auth/refresh': unauthorized });
    renderAt('/nope');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  });
});

describe('session expiry', () => {
  it('tells the user the session expired and returns them to where they were after login', async () => {
    let calls = 0;
    mockApi({
      'POST /auth/refresh': () => (calls++ === 0 ? { status: 200, body: session } : unauthorized),
      'GET /income': unauthorized,
    });
    const router = renderAt('/income');
    expect(await screen.findByText(/session expired/i)).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');
    expect((router.state.location.state as { from: string }).from).toBe('/income');
  });

  it('keeps the session when the connection fails during renewal', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).replace(/^.*\/api\/v1/, '');
      const key = `${init?.method ?? 'GET'} ${path}`;
      if (key === 'POST /auth/refresh' && fetchMock.mock.calls.length === 1) {
        return new Response(JSON.stringify(session), { status: 200 });
      }
      if (key === 'GET /income') return new Response(null, { status: 401 });
      throw new TypeError('offline');
    });
    vi.stubGlobal('fetch', fetchMock);
    const router = renderAt('/income');
    await screen.findByRole('button', { name: 'Log out' });
    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(2));
    expect(router.state.location.pathname).toBe('/income');
    expect(screen.queryByText(/session expired/i)).toBeNull();
  });
});

describe('confirmation toast', () => {
  it('confirms a successful change, but not a silent one', async () => {
    const { announceMutation } = await import('../api/mutated');
    const { Toaster } = await import('./Toaster');
    render(<Toaster />);
    expect(screen.queryByTestId('toast')).toBeNull();
    act(() => announceMutation('POST', '/bills/sync'));
    expect(screen.queryByTestId('toast')).toBeNull();
    act(() => announceMutation('DELETE', '/transactions/1'));
    expect(screen.getByTestId('toast').textContent).toBe('Deleted');
    act(() => announceMutation('POST', '/bills/1/pay'));
    expect(screen.getByTestId('toast').textContent).toBe('Marked as paid');
    act(() => announceMutation('PATCH', '/goals/1'));
    expect(screen.getByTestId('toast').textContent).toBe('Saved');
  });
});

describe('load error while offline', () => {
  it('says there is no connection instead of the page text', async () => {
    const { LoadErrorText } = await import('./LoadErrorText');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(
      <p>
        <LoadErrorText message="home.loadError" />
      </p>,
    );
    expect(screen.getByText(/Cannot reach the server/)).toBeTruthy();
  });
});

import type {
  CurrencyCode,
  LoginInput,
  RegisterInput,
  SessionResponse,
  UserResponse,
} from '@pennypeak/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ApiError, apiGet, apiPost, apiSend } from '../../api/client';
import { deviceRequest, deviceWipe, openDevice } from '../../device/deviceClient';
import { getStorageMode, setStorageMode, type StorageMode } from '../../device/storageMode';
import { forgetAnswers, rememberAnswer } from '../../api/lastAnswer';
import { announceMutation } from '../../api/mutated';

type AuthState =
  | { status: 'loading' }
  /**
   * `expired`: the user was logged in and the server ended their session (not a normal logout).
   * `deleted`: the user just deleted their account.
   */
  | { status: 'anonymous'; expired?: boolean; deleted?: boolean; deviceFailed?: string }
  | { status: 'authenticated'; user: UserResponse; accessToken: string };

/** The token a device session carries: nothing is checked, but the screens expect one. */
const DEVICE_TOKEN = 'device';

interface AuthContextValue {
  state: AuthState;
  /** Where this device keeps the person's data (ADR-060). */
  mode: StorageMode;
  /** Starts using PennyPeak with everything kept on this device: no account, no password. */
  startOnDevice: (input: { currency: CurrencyCode; country?: string }) => Promise<void>;
  /** Makes a cloud session (from a login or sign-up) the current one and switches to the cloud. */
  adoptCloudSession: (session: SessionResponse) => void;
  /** Switches to the data on this device, signing the cloud session out of the app. */
  adoptDevice: () => Promise<void>;
  /** Tries to open the data on this device again after it failed to start. */
  retryDevice: () => void;
  /** Gives up on the device and goes back to the cloud sign-in. */
  chooseCloud: () => void;
  login: (input: LoginInput) => Promise<void>;
  /** Creates the account and logs the new user in at once (ADR-042). */
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  /** Ends every session of the user, on all devices, then leaves the app. */
  logoutEverywhere: () => Promise<void>;
  /**
   * Deletes the account and all of its data for good, after checking the password again, then
   * leaves the app. A wrong password rejects with a 403 ApiError and keeps the session.
   */
  deleteAccount: (password: string) => Promise<void>;
  /** Saves the currency amounts are shown in. Nothing is converted. */
  changeCurrency: (currency: CurrencyCode) => Promise<void>;
  /** Saves where the person lives. Bills read from now on use it; saved ones stay as they are. */
  changeCountry: (country: string) => Promise<void>;
  /** Whether AI may read the bill emails PennyPeak cannot read. Turning it on is the consent. */
  changeAiEmailBills: (on: boolean) => Promise<void>;
  /**
   * GET with the access token. If the token has expired (15 minutes), the session is renewed from
   * the refresh cookie and the request is retried once; if that fails the user is logged out.
   */
  authedGet: <T>(path: string) => Promise<T>;
  /** Like authedGet, for changes. The body is sent as JSON; a 204 answer gives back null. */
  authedSend: <T>(
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
  ) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

let pendingRefresh: Promise<SessionResponse | null> | null = null;

/**
 * Restores a session from the refresh cookie. Shared between callers: the server rotates the
 * refresh token on every use, so two simultaneous requests (React StrictMode runs effects twice
 * in development) must not both spend the same token.
 */
function restoreSession(): Promise<SessionResponse | null> {
  pendingRefresh ??= apiPost<SessionResponse>('/auth/refresh')
    .catch((error: unknown) => {
      // Only a refusal (no or invalid cookie) means "no session". A dropped connection or a server
      // fault says nothing about the session, so it must not log anyone out.
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) return null;
      throw error;
    })
    .finally(() => {
      pendingRefresh = null;
    });
  return pendingRefresh;
}

/**
 * What this device remembered about the deleted account: the pinned bottom bar, dismissed savings
 * ideas and the day's quote. Theme and language are about the device, not the account, and stay.
 */
const ACCOUNT_KEYS = [
  'pennypeak.storage',
  'pennypeak.offlineDownload',
  'pennypeak-bar',
  'pennypeak.dismissedIdeas',
  'pennypeak.quote.seen',
  'pennypeak.start',
  'pennypeak.addChosen',
];

function forgetAccountOnThisDevice(): void {
  try {
    for (const key of ACCOUNT_KEYS) window.localStorage.removeItem(key);
  } catch {
    // Storage blocked (private mode): there is nothing to forget.
  }
}

function toAuthenticated(session: SessionResponse): AuthState {
  return { status: 'authenticated', user: session.user, accessToken: session.accessToken };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [mode, setMode] = useState<StorageMode>(getStorageMode);
  const [attempt, setAttempt] = useState(0);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    let active = true;
    // A session that was just started (sign-up on a device, a move between places) is already set.
    if (stateRef.current.status === 'authenticated') return;
    if (mode === 'device') {
      // No server, no cookie: the person is whoever holds this device.
      openDevice()
        .then(() => deviceRequest<UserResponse>('GET', '/me'))
        .then(
          (user) =>
            active && setState({ status: 'authenticated', user, accessToken: DEVICE_TOKEN }),
        )
        .catch(
          (error: unknown) =>
            active &&
            setState({
              status: 'anonymous',
              deviceFailed: error instanceof Error ? error.message : 'unknown',
            }),
        );
      return () => {
        active = false;
      };
    }
    restoreSession()
      .then(
        (session) =>
          active && setState(session ? toAuthenticated(session) : { status: 'anonymous' }),
      )
      .catch(() => active && setState({ status: 'anonymous' }));
    return () => {
      active = false;
    };
    // `attempt` lets "Try again" run this again; the mode never changes without a reload of state.
  }, [mode, attempt]);

  const startOnDevice = useCallback(async (input: { currency: CurrencyCode; country?: string }) => {
    await openDevice();
    setStorageMode('device');
    await deviceRequest<UserResponse>('PUT', '/me/currency', { currency: input.currency });
    if (input.country) {
      await deviceRequest<UserResponse>('PUT', '/me/country', { country: input.country });
    }
    const user = await deviceRequest<UserResponse>('GET', '/me');
    setMode('device');
    setState({ status: 'authenticated', user, accessToken: DEVICE_TOKEN });
  }, []);

  const adoptCloudSession = useCallback((session: SessionResponse) => {
    setStorageMode('cloud');
    setMode('cloud');
    setState(toAuthenticated(session));
  }, []);

  const adoptDevice = useCallback(async () => {
    await openDevice();
    setStorageMode('device');
    const user = await deviceRequest<UserResponse>('GET', '/me');
    setMode('device');
    setState({ status: 'authenticated', user, accessToken: DEVICE_TOKEN });
  }, []);

  const retryDevice = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  const chooseCloud = useCallback(() => {
    setStorageMode('cloud');
    setMode('cloud');
    setState({ status: 'loading' });
  }, []);

  const login = useCallback(async (input: LoginInput) => {
    const session = await apiPost<SessionResponse>('/auth/login', input);
    setState(toAuthenticated(session));
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const session = await apiPost<SessionResponse>('/auth/register', input);
    setState(toAuthenticated(session));
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiPost('/auth/logout');
    } finally {
      // Leave the app even if the server could not be reached; the cookie expires on its own.
      setState({ status: 'anonymous' });
    }
  }, []);

  // What was read belongs to whoever was signed in.
  useEffect(() => {
    if (state.status !== 'authenticated') forgetAnswers();
  }, [state.status]);

  const accessToken = state.status === 'authenticated' ? state.accessToken : undefined;
  // A 401 means the server refused the request before doing anything, so retrying a change once
  // with a renewed token cannot apply it twice.
  const authed = useCallback(
    async <T,>(call: (token: string | undefined) => Promise<T>): Promise<T> => {
      try {
        return await call(accessToken);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        // Offline or server down: this throws, the session is kept and the caller shows the problem.
        const renewed = await restoreSession();
        if (!renewed) {
          setState({ status: 'anonymous', expired: true });
          throw error;
        }
        setState(toAuthenticated(renewed));
        return call(renewed.accessToken);
      }
    },
    [accessToken],
  );

  const authedGet = useCallback(
    async <T,>(path: string): Promise<T> => {
      const data = await authed((token) => apiGet<T>(path, token));
      rememberAnswer(path, data);
      return data;
    },
    [authed],
  );

  const authedSend = useCallback(
    async <T,>(
      method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
      path: string,
      body?: unknown,
    ): Promise<T> => {
      const result = await authed((token) => apiSend<T>(method, path, body, token));
      announceMutation(method, path);
      return result;
    },
    [authed],
  );

  const logoutEverywhere = useCallback(async () => {
    await authedSend<null>('POST', '/me/logout-all');
    setState({ status: 'anonymous' });
  }, [authedSend]);

  const deleteAccount = useCallback(
    async (password: string) => {
      if (mode === 'device') {
        // Erasing a device has no password to check: the phone itself is the key.
        await deviceRequest<null>('DELETE', '/me');
        await deviceWipe();
        forgetAccountOnThisDevice();
        setStorageMode('cloud');
        setMode('cloud');
        setState({ status: 'anonymous', deleted: true });
        return;
      }
      await authedSend<null>('DELETE', '/me', { password });
      forgetAccountOnThisDevice();
      setState({ status: 'anonymous', deleted: true });
    },
    [authedSend, mode],
  );

  const changeCurrency = useCallback(
    async (currency: CurrencyCode) => {
      const user = await authedSend<UserResponse>('PUT', '/me/currency', { currency });
      setState((current) => (current.status === 'authenticated' ? { ...current, user } : current));
    },
    [authedSend],
  );

  const changeCountry = useCallback(
    async (country: string) => {
      const user = await authedSend<UserResponse>('PUT', '/me/country', { country });
      setState((current) => (current.status === 'authenticated' ? { ...current, user } : current));
    },
    [authedSend],
  );

  const changeAiEmailBills = useCallback(
    async (on: boolean) => {
      const user = await authedSend<UserResponse>('PUT', '/me/ai-email-bills', { on });
      setState((current) => (current.status === 'authenticated' ? { ...current, user } : current));
    },
    [authedSend],
  );

  const value = useMemo(
    () => ({
      state,
      mode,
      startOnDevice,
      adoptCloudSession,
      adoptDevice,
      retryDevice,
      chooseCloud,
      login,
      register,
      logout,
      logoutEverywhere,
      deleteAccount,
      changeCurrency,
      changeCountry,
      changeAiEmailBills,
      authedGet,
      authedSend,
    }),
    [
      state,
      mode,
      startOnDevice,
      adoptCloudSession,
      adoptDevice,
      retryDevice,
      chooseCloud,
      login,
      register,
      logout,
      logoutEverywhere,
      deleteAccount,
      changeCurrency,
      changeCountry,
      changeAiEmailBills,
      authedGet,
      authedSend,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}

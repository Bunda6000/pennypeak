import { type ReactNode, Suspense } from 'react';
import { Navigate, useLocation } from 'react-router';
import { AppShell } from '../../components/AppShell';
import { LoadingStatus } from '../../components/LoadingStatus';
import { SplashScreen } from '../../components/SplashScreen';
import { setCurrency } from '../../money';
import { DeviceProblem } from './DeviceProblem';
import { useAuth } from './AuthContext';

/**
 * Shows the page to logged-in users and sends everyone else to the login page. Amounts are shown in
 * the user's own currency (ADR-038).
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'loading') {
    return <SplashScreen />;
  }
  // Remember where the user was, so logging in again (e.g. after the session expired) returns there.
  if (state.status === 'anonymous' && state.deviceFailed !== undefined) {
    return <DeviceProblem detail={state.deviceFailed} />;
  }
  if (state.status === 'anonymous') {
    // Someone who simply opens the app without an account meets the welcome screen first; a session
    // that ended, or a deep link, goes straight to the login form.
    if (location.pathname === '/' && !location.search && !state.expired && !state.deleted) {
      return <Navigate to="/welcome" replace />;
    }
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  setCurrency(state.user.currency);
  // A new key remounts the screens when the currency changes, so every amount is redrawn.
  return (
    <AppShell key={state.user.currency}>
      {/* The frame stays while a screen is being fetched. */}
      <Suspense fallback={<LoadingStatus />}>{children}</Suspense>
    </AppShell>
  );
}

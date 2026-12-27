import { lazy, Suspense } from 'react';
import { Navigate, Outlet, type RouteObject } from 'react-router';
import { LoadingStatus } from './components/LoadingStatus';
import { NotFoundPage, RouteError } from './components/RouteError';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { RequireAuth } from './features/auth/RequireAuth';
import { CoachPage } from './features/coach/CoachPage';
import { GoalsPage } from './features/goals/GoalsPage';
import { HomePage } from './features/home/HomePage';
import { IncomePage } from './features/income/IncomePage';
import { CategorySpendingPage } from './features/spending/CategorySpendingPage';
import { FromBills, SpendingPage } from './features/spending/SpendingPage';
import { AddExpensePage } from './features/spending/AddExpensePage';
import { StartPage } from './features/welcome/StartPage';
import { WelcomePage } from './features/welcome/WelcomePage';

// The screens opened now and then are fetched when they are first needed, so the app starts sooner.
const BudgetGridPage = lazy(async () => ({
  default: (await import('./features/budget/BudgetGridPage')).BudgetGridPage,
}));
const CategoriesPage = lazy(async () => ({
  default: (await import('./features/categories/CategoriesPage')).CategoriesPage,
}));
const AuthorizePage = lazy(async () => ({
  default: (await import('./features/connect/AuthorizePage')).AuthorizePage,
}));
const ConnectChatgptPage = lazy(async () => ({
  default: (await import('./features/connect/ConnectChatgptPage')).ConnectChatgptPage,
}));
const ConnectClaudePage = lazy(async () => ({
  default: (await import('./features/connect/ConnectClaudePage')).ConnectClaudePage,
}));
const ConnectPage = lazy(async () => ({
  default: (await import('./features/connect/ConnectPage')).ConnectPage,
}));
const FeedbackPage = lazy(async () => ({
  default: (await import('./features/feedback/FeedbackPage')).FeedbackPage,
}));
const InboxPage = lazy(async () => ({
  default: (await import('./features/inbox/InboxPage')).InboxPage,
}));
const DeleteAccountPage = lazy(async () => ({
  default: (await import('./features/legal/DeleteAccountPage')).DeleteAccountPage,
}));
const PrivacyPolicyPage = lazy(async () => ({
  default: (await import('./features/legal/PrivacyPolicyPage')).PrivacyPolicyPage,
}));
const ImportPage = lazy(async () => ({
  default: (await import('./features/import/ImportPage')).ImportPage,
}));
const SettingsPage = lazy(async () => ({
  default: (await import('./features/settings/SettingsPage')).SettingsPage,
}));
const LedgerPage = lazy(async () => ({
  default: (await import('./features/obligations/LedgerPage')).LedgerPage,
}));
const ScanBillPage = lazy(async () => ({
  default: (await import('./features/smartimport/ScanBillPage')).ScanBillPage,
}));
const BankImportPage = lazy(async () => ({
  default: (await import('./features/smartimport/BankImportPage')).BankImportPage,
}));
const MoveToCloudPage = lazy(async () => ({
  default: (await import('./features/auth/MoveToCloudPage')).MoveToCloudPage,
}));

const appRoutes: RouteObject[] = [
  {
    path: '/',
    element: (
      <RequireAuth>
        <HomePage />
      </RequireAuth>
    ),
  },
  {
    path: '/budget',
    element: (
      <RequireAuth>
        <BudgetGridPage />
      </RequireAuth>
    ),
  },
  {
    path: '/forecast',
    element: <Navigate to="/coach#forecast" replace />,
  },
  {
    path: '/coach',
    element: (
      <RequireAuth>
        <CoachPage />
      </RequireAuth>
    ),
  },
  {
    path: '/goals',
    element: (
      <RequireAuth>
        <GoalsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/import',
    element: (
      <RequireAuth>
        <ImportPage />
      </RequireAuth>
    ),
  },
  {
    path: '/inbox',
    element: (
      <RequireAuth>
        <InboxPage />
      </RequireAuth>
    ),
  },
  {
    path: '/move-to-cloud',
    element: (
      <RequireAuth>
        <MoveToCloudPage />
      </RequireAuth>
    ),
  },
  {
    path: '/settings',
    element: (
      <RequireAuth>
        <SettingsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/connect',
    element: (
      <RequireAuth>
        <ConnectPage />
      </RequireAuth>
    ),
  },
  {
    path: '/connect/claude',
    element: (
      <RequireAuth>
        <ConnectClaudePage />
      </RequireAuth>
    ),
  },
  {
    path: '/connect/chatgpt',
    element: (
      <RequireAuth>
        <ConnectChatgptPage />
      </RequireAuth>
    ),
  },
  {
    path: '/connect/authorize',
    element: (
      <RequireAuth>
        <AuthorizePage />
      </RequireAuth>
    ),
  },
  {
    path: '/feedback',
    element: (
      <RequireAuth>
        <FeedbackPage />
      </RequireAuth>
    ),
  },
  {
    path: '/categories',
    element: (
      <RequireAuth>
        <CategoriesPage />
      </RequireAuth>
    ),
  },
  {
    path: '/expenses/new',
    element: (
      <RequireAuth>
        <AddExpensePage />
      </RequireAuth>
    ),
  },
  {
    path: '/transactions',
    element: (
      <RequireAuth>
        <Navigate to="/spending?tab=expenses" replace />
      </RequireAuth>
    ),
  },
  {
    path: '/spending',
    element: (
      <RequireAuth>
        <SpendingPage />
      </RequireAuth>
    ),
  },
  {
    path: '/spending/:categoryId',
    element: (
      <RequireAuth>
        <CategorySpendingPage />
      </RequireAuth>
    ),
  },
  {
    path: '/income',
    element: (
      <RequireAuth>
        <IncomePage />
      </RequireAuth>
    ),
  },
  {
    path: '/bills',
    element: (
      <RequireAuth>
        <FromBills />
      </RequireAuth>
    ),
  },
  {
    path: '/obligations',
    element: (
      <RequireAuth>
        <Navigate to="/spending?tab=recurring" replace />
      </RequireAuth>
    ),
  },
  {
    path: '/bills/scan',
    element: (
      <RequireAuth>
        <ScanBillPage />
      </RequireAuth>
    ),
  },
  {
    path: '/bills/import',
    element: (
      <RequireAuth>
        <BankImportPage />
      </RequireAuth>
    ),
  },
  {
    path: '/obligations/:id/history',
    element: (
      <RequireAuth>
        <LedgerPage />
      </RequireAuth>
    ),
  },
  { path: '/welcome', element: <WelcomePage /> },
  { path: '/start', element: <StartPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  // Public: Google Play links to both, and they must open without logging in.
  { path: '/privacy', element: <PrivacyPolicyPage /> },
  { path: '/delete-account', element: <DeleteAccountPage /> },
];

/** A crash in any page shows RouteError, and an unknown address shows the not-found page. */
export const routes: RouteObject[] = [
  {
    element: (
      <Suspense fallback={<LoadingStatus />}>
        <Outlet />
      </Suspense>
    ),
    errorElement: <RouteError />,
    children: [...appRoutes, { path: '*', element: <NotFoundPage /> }],
  },
];

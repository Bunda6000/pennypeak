import { Navigate, type RouteObject } from 'react-router';
import { NotFoundPage, RouteError } from './components/RouteError';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { RequireAuth } from './features/auth/RequireAuth';
import { BudgetGridPage } from './features/budget/BudgetGridPage';
import { CategoriesPage } from './features/categories/CategoriesPage';
import { AuthorizePage } from './features/connect/AuthorizePage';
import { ConnectChatgptPage } from './features/connect/ConnectChatgptPage';
import { ConnectClaudePage } from './features/connect/ConnectClaudePage';
import { ConnectPage } from './features/connect/ConnectPage';
import { CoachPage } from './features/coach/CoachPage';
import { FeedbackPage } from './features/feedback/FeedbackPage';
import { ForecastPage } from './features/forecast/ForecastPage';
import { GoalsPage } from './features/goals/GoalsPage';
import { HomePage } from './features/home/HomePage';
import { InboxPage } from './features/inbox/InboxPage';
import { DeleteAccountPage } from './features/legal/DeleteAccountPage';
import { PrivacyPolicyPage } from './features/legal/PrivacyPolicyPage';
import { ImportPage } from './features/import/ImportPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { IncomePage } from './features/income/IncomePage';
import { BillsPage } from './features/obligations/BillsPage';
import { LedgerPage } from './features/obligations/LedgerPage';
import { AddExpensePage } from './features/spending/AddExpensePage';
import { ScanBillPage } from './features/smartimport/ScanBillPage';
import { BankImportPage } from './features/smartimport/BankImportPage';
import { MoveToCloudPage } from './features/auth/MoveToCloudPage';
import { StartPage } from './features/welcome/StartPage';
import { WelcomePage } from './features/welcome/WelcomePage';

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
    element: (
      <RequireAuth>
        <ForecastPage />
      </RequireAuth>
    ),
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
        <Navigate to="/bills?tab=expenses" replace />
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
        <BillsPage />
      </RequireAuth>
    ),
  },
  {
    path: '/obligations',
    element: (
      <RequireAuth>
        <Navigate to="/bills?tab=recurring" replace />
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
    errorElement: <RouteError />,
    children: [...appRoutes, { path: '*', element: <NotFoundPage /> }],
  },
];

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useAuth } from '../features/auth/AuthContext';
import { LanguageSwitch } from '../i18n/LanguageSwitch';
import { type MessageKey } from '../i18n/messages';
import { useT } from '../i18n/translate';
import { usePresence } from '../motion/motion';
import { Swap } from '../motion/Swap';
import { AddButton } from './AddButton';
import { Logo, NavIcon, type NavIconName } from './NavIcon';
import { OfflineBanner } from './OfflineBanner';
import { OfflineDownloadBanner } from './OfflineDownloadUi';
import { Toaster } from './Toaster';

interface NavItem {
  to: string;
  label: MessageKey;
  icon: NavIconName;
  end?: boolean;
}

/** The main screens: two on each side of the add button in the phone's bottom bar. */
const TABS: NavItem[] = [
  { to: '/', label: 'nav.home', icon: 'home', end: true },
  { to: '/bills', label: 'nav.bills', icon: 'bills' },
  { to: '/goals', label: 'nav.goals', icon: 'goals' },
  { to: '/coach', label: 'nav.coach', icon: 'coach' },
];

/** Less frequent screens: in the phone's menu, and grouped under "More" in the side menu. */
const MORE: NavItem[] = [
  { to: '/income', label: 'nav.income', icon: 'income' },
  { to: '/budget', label: 'nav.budget', icon: 'budget' },
  { to: '/categories', label: 'nav.categories', icon: 'categories' },
  { to: '/import', label: 'nav.import', icon: 'import' },
  { to: '/settings', label: 'nav.settings', icon: 'settings' },
];

/** Screens that are a form for adding something themselves. */
const NO_ADD_BUTTON = ['/expenses/new', '/bills/scan', '/bills/import', '/import'];

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 text-center text-xs ${
    isActive ? 'font-semibold text-emerald-700' : 'font-medium text-gray-600'
  }`;

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm ${
    isActive ? 'bg-emerald-50 font-semibold text-emerald-800' : 'text-gray-700 hover:bg-gray-100'
  }`;

const line = (path: string) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
  >
    <path d={path} />
  </svg>
);

/**
 * The frame of every logged-in screen. Phones: a top bar with the menu, and a bottom bar of the
 * four main screens around the add button. Desktop (lg and up): a fixed side menu, so every screen
 * is one click away and the content gets the rest of the width.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { state, logout, mode } = useAuth();
  const onDevice = mode === 'device';
  const { t } = useT();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const menu = usePresence(open);
  const menuButton = useRef<HTMLButtonElement>(null);
  const showAdd = !NO_ADD_BUTTON.some((prefix) => pathname.startsWith(prefix));
  const name = state.status === 'authenticated' ? (state.user.displayName ?? state.user.email) : '';

  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      close();
      menuButton.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  const renderItem = (link: NavItem) => (
    <NavLink key={link.to} to={link.to} end={link.end} className={linkClass} onClick={close}>
      <NavIcon name={link.icon} size={20} />
      {t(link.label)}
    </NavLink>
  );

  const feedbackLink = (
    <Link
      to="/feedback"
      state={{ from: pathname }}
      onClick={close}
      className={linkClass({ isActive: false })}
    >
      <NavIcon name="feedback" size={20} />
      {t('fb.short')}
    </Link>
  );

  const account = (
    <div className="flex flex-col gap-3 border-t border-gray-200 pt-3">
      {!onDevice && <p className="truncate px-3 text-xs text-gray-600">{name}</p>}
      <div className="flex items-center justify-between gap-2 px-3">
        {/* A device has no account to log out of; Settings can erase or move the data. */}
        {!onDevice && (
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50"
          >
            {t('common.logOut')}
          </button>
        )}
        <LanguageSwitch />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      <div className="lg:pl-60">
        <OfflineBanner />
        <OfflineDownloadBanner deviceMode={onDevice} />
      </div>
      {menu.present && (
        <div
          aria-hidden="true"
          data-closing={menu.closing}
          onClick={close}
          className="pp-veil z-30 lg:hidden"
        />
      )}
      <header
        className={`sticky top-0 flex items-center justify-between bg-gray-50 px-4 py-1 lg:hidden ${
          menu.present ? 'z-40' : 'z-20'
        }`}
      >
        <span className="flex items-center gap-2">
          <Logo size={28} />
          <span className="font-display text-base font-bold tracking-tight">PennyPeak</span>
        </span>
        {menu.present && (
          <div
            id="phone-menu"
            data-closing={menu.closing}
            inert={menu.closing}
            className="pp-menu absolute top-1 right-2 w-64 rounded-[20px] border border-gray-200 bg-white px-2 pt-12 pb-4 shadow-lg"
          >
            <nav aria-label={t('nav.menu')} className="flex flex-col">
              {MORE.map(renderItem)}
              {!onDevice && feedbackLink}
            </nav>
            {account}
          </div>
        )}
        <button
          ref={menuButton}
          type="button"
          aria-label={t(open ? 'nav.closeMenu' : 'nav.menu')}
          aria-expanded={open}
          aria-controls="phone-menu"
          onClick={() => setOpen((value) => !value)}
          className="relative -mr-1 flex size-12 items-center justify-center rounded-xl text-gray-900"
        >
          <Swap
            on={open}
            from={line('M4 7h16M4 12h16M4 17h16')}
            to={line('M6 6l12 12M18 6L6 18')}
          />
        </button>
      </header>

      <aside
        id="main-menu"
        className="fixed inset-y-0 left-0 z-10 hidden w-60 flex-col border-r border-gray-200 bg-white px-4 py-6 lg:flex"
      >
        <p className="flex items-center gap-2.5 px-2">
          <Logo size={34} />
          <span className="font-display text-[21px] font-bold tracking-tight">PennyPeak</span>
        </p>
        <nav aria-label={t('nav.main')} className="mt-6 flex flex-col gap-1">
          {TABS.map(renderItem)}
          <p className="mt-3 px-3 text-xs font-medium tracking-wide text-gray-600 uppercase">
            {t('nav.more')}
          </p>
          {MORE.map(renderItem)}
          {!onDevice && feedbackLink}
        </nav>
        <div className="mt-auto">{account}</div>
      </aside>

      <main className="pb-32 lg:pb-0 lg:pl-60">{children}</main>
      <Toaster />

      <nav
        aria-label={t('nav.quick')}
        className="pp-tabbar fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-gray-200 bg-white px-1 pt-1 pb-[max(8px,env(safe-area-inset-bottom))] lg:hidden"
      >
        {TABS.map((tab, index) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            // The middle column belongs to the add button.
            style={{ gridColumn: index < 2 ? index + 1 : index + 2 }}
            className={tabClass}
          >
            <NavIcon name={tab.icon} />
            <span>{t(tab.label)}</span>
          </NavLink>
        ))}
      </nav>
      {showAdd && <AddButton key={pathname} />}
    </div>
  );
}

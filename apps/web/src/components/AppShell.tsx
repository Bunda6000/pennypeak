import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { SortableItem } from '../features/categories/Sortable';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useAuth } from '../features/auth/AuthContext';
import { LanguageSwitch } from '../i18n/LanguageSwitch';
import { type MessageKey } from '../i18n/messages';
import { useT } from '../i18n/translate';
import { BAR_SLOTS, getBar, pinned as pinnedBar, saveBar, useBar } from '../navBar';
import { OfflineBanner } from './OfflineBanner';
import { OfflineDownloadBanner } from './OfflineDownloadUi';
import { Toaster } from './Toaster';
import { AddButton } from './AddButton';
import { Logo, NavIcon, type NavIconName } from './NavIcon';

interface NavItem {
  to: string;
  label: MessageKey;
  icon: NavIconName;
  end?: boolean;
}

/** The main screens. On phones four of them sit in the bottom bar, the rest are under "More". */
const TABS: NavItem[] = [
  { to: '/', label: 'nav.home', icon: 'home', end: true },
  { to: '/bills', label: 'nav.bills', icon: 'bills' },
  { to: '/goals', label: 'nav.goals', icon: 'goals' },
  { to: '/forecast', label: 'nav.forecast', icon: 'forecast' },
  { to: '/coach', label: 'nav.coach', icon: 'coach' },
];

/** Less frequent screens, grouped under "More" in the side and phone menus. */
const MORE: NavItem[] = [
  { to: '/income', label: 'nav.income', icon: 'income' },
  { to: '/budget', label: 'nav.budget', icon: 'budget' },
  { to: '/categories', label: 'nav.categories', icon: 'categories' },
  { to: '/import', label: 'nav.import', icon: 'import' },
  { to: '/settings', label: 'nav.settings', icon: 'settings' },
];

/** Every screen, in the order the menu shows them. The bar holds the ones you pin. */
const ALL: NavItem[] = [...TABS, ...MORE];
const ALL_PATHS = ALL.map((item) => item.to);

/** Screens where the floating add button is hidden. */
const NO_ADD_BUTTON = [
  '/expenses/new',
  '/bills/scan',
  '/bills/import',
  '/import',
  '/settings',
  '/feedback',
];

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 text-center text-[11px] ${
    isActive ? 'font-semibold text-emerald-700' : 'font-medium text-gray-600'
  }`;

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm ${
    isActive ? 'bg-emerald-50 font-semibold text-emerald-800' : 'text-gray-700 hover:bg-gray-100'
  }`;

/**
 * The frame of every logged-in screen. Phones: a top bar with a menu button and a bar of the five main screens at the bottom. Desktop (lg and up):
 * a fixed side menu, so every screen is one click away and the content gets the rest of the width.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { state, logout, authedSend, mode } = useAuth();
  const onDevice = mode === 'device';
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [customising, setCustomising] = useState(false);
  const pinned = useBar(ALL_PATHS);
  const bar = pinned.flatMap((to) => ALL.filter((item) => item.to === to));
  const serverBar = state.status === 'authenticated' ? state.user.navBar : null;
  // The bar follows the account: what the server holds wins over what this device remembers.
  useEffect(() => {
    if (!serverBar || serverBar.length === 0) return;
    const valid = serverBar.filter((to) => ALL_PATHS.includes(to));
    if (valid.length > 0 && valid.join() !== getBar(ALL_PATHS).join()) saveBar(valid);
  }, [serverBar]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onBarDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    changeBar(
      arrayMove(pinned, pinned.indexOf(String(active.id)), pinned.indexOf(String(over.id))),
    );
  };
  const changeBar = (next: string[] | null) => {
    if (!next) return;
    saveBar(next);
    void authedSend('PUT', '/me/nav-bar', { items: next }).catch(() => {
      // Kept on this device; it is sent again with the next change.
    });
  };
  const { pathname } = useLocation();
  // Not on the screens that are forms themselves, where the button would sit on top of the fields.
  const showAdd = !NO_ADD_BUTTON.some((prefix) => pathname.startsWith(prefix));

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      setCustomising(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const closeMenu = () => {
    setOpen(false);
    setCustomising(false);
  };

  const renderItem = (link: NavItem, handle?: ReactNode) => {
    const isPinned = pinned.includes(link.to);
    const full = !isPinned && pinned.length >= BAR_SLOTS;
    if (customising) {
      return (
        <div
          key={link.to}
          className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm text-gray-800"
        >
          {handle}
          <NavIcon name={link.icon} size={20} />
          <span className="mr-auto">{t(link.label)}</span>
          <button
            type="button"
            aria-pressed={isPinned}
            aria-label={t(isPinned ? 'nav.unpin' : 'nav.pin', { name: t(link.label) })}
            disabled={full || (isPinned && pinned.length === 1)}
            onClick={() => changeBar(pinnedBar(link.to, pinned))}
            className={`flex h-11 w-11 items-center justify-center rounded-xl disabled:opacity-30 ${
              isPinned ? 'text-emerald-700' : 'text-gray-500'
            }`}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill={isPinned ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
            </svg>
          </button>
        </div>
      );
    }
    return (
      <NavLink
        key={link.to}
        to={link.to}
        end={link.end}
        className={linkClass}
        onClick={() => closeMenu()}
      >
        <NavIcon name={link.icon} size={20} />
        {t(link.label)}
      </NavLink>
    );
  };

  const name = state.status === 'authenticated' ? (state.user.displayName ?? state.user.email) : '';

  /** A pill with a speech bubble and the word "Feedback": in the phone's top bar and under the name in the side menu. */
  const feedbackLink = (
    <Link
      to="/feedback"
      state={{ from: pathname }}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-emerald-600 bg-white px-3 text-sm font-medium text-emerald-800 hover:bg-emerald-50"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
      </svg>
      {t('fb.short')}
    </Link>
  );

  return (
    <div className="min-h-screen">
      <div className="lg:pl-60">
        <OfflineBanner />
        <OfflineDownloadBanner deviceMode={onDevice} />
      </div>
      <header className="flex items-center justify-between px-4 py-2 lg:hidden">
        <span className="flex items-center gap-2">
          <Logo size={28} />
          <span className="font-display text-base font-bold tracking-tight">PennyPeak</span>
        </span>
        {!onDevice && feedbackLink}
      </header>

      {open && (
        <div
          aria-hidden="true"
          onClick={() => closeMenu()}
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
        />
      )}
      <aside
        id="main-menu"
        className={`${open ? 'fixed inset-x-0 bottom-0 z-40 max-h-[80vh] overflow-y-auto rounded-t-2xl shadow-2xl' : 'hidden'} border-t bg-white px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] lg:static lg:max-h-none lg:overflow-visible lg:rounded-none lg:shadow-none lg:border-t-0 lg:fixed lg:inset-y-0 lg:left-0 lg:z-10 lg:flex lg:w-60 lg:flex-col lg:border-r lg:border-b-0 lg:px-4 lg:py-6`}
      >
        <p className="hidden items-center gap-2.5 px-2 lg:flex">
          <Logo size={34} />
          <span className="font-display text-[21px] font-bold tracking-tight">PennyPeak</span>
        </p>
        {/* Phones show the button in the top bar; here it sits under the name. */}
        {!onDevice && <div className="hidden px-2 lg:mt-4 lg:block">{feedbackLink}</div>}
        <nav aria-label={t('nav.main')} className="mt-1 flex flex-col gap-1 lg:mt-6">
          {customising ? (
            <>
              <p className="px-3 text-xs font-medium tracking-wide text-gray-600 uppercase">
                {t('nav.inBar')}
              </p>
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={onBarDragEnd}
              >
                <SortableContext items={pinned} strategy={verticalListSortingStrategy}>
                  <ul className="flex flex-col gap-1">
                    {bar.map((link) => (
                      <SortableItem key={link.to} id={link.to} name={t(link.label)}>
                        {(handle) => renderItem(link, handle)}
                      </SortableItem>
                    ))}
                  </ul>
                </SortableContext>
              </DndContext>
              <p className="mt-3 px-3 text-xs font-medium tracking-wide text-gray-600 uppercase">
                {t('nav.more')}
              </p>
              {ALL.filter((link) => !pinned.includes(link.to)).map((link) => renderItem(link))}
            </>
          ) : (
            <>
              {TABS.map((link) => renderItem(link))}
              <p className="mt-3 px-3 text-xs font-medium tracking-wide text-gray-600 uppercase">
                {t('nav.more')}
              </p>
              {MORE.map((link) => renderItem(link))}
            </>
          )}
        </nav>
        <div className="mt-2 px-1 lg:hidden">
          {customising && (
            <p className="px-2 pb-1 text-xs text-gray-600">{t('nav.barHint', { n: BAR_SLOTS })}</p>
          )}
          <button
            type="button"
            onClick={() => setCustomising((value) => !value)}
            className="min-h-11 rounded-xl px-2 text-sm font-medium text-emerald-700 hover:bg-gray-100"
          >
            {t(customising ? 'nav.customiseDone' : 'nav.customise')}
          </button>
        </div>
        <div className="mt-4 flex flex-col gap-3 border-t pt-4 lg:mt-auto">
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
      </aside>

      <main className="pb-28 lg:pb-0 lg:pl-60">{children}</main>
      <Toaster />
      {showAdd && !open && (
        <AddButton
          icon={
            <svg
              width="30"
              height="30"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinejoin="round"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M4 8h3l2-3h6l2 3h3v11H4zM12 11a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7z" />
            </svg>
          }
        />
      )}

      <nav
        aria-label={t('nav.quick')}
        className="pp-tabbar fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t bg-white px-1 pt-1 pb-[max(8px,env(safe-area-inset-bottom))] lg:hidden"
      >
        {bar.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.end} className={tabClass}>
            <NavIcon name={tab.icon} />
            <span>{t(tab.label)}</span>
          </NavLink>
        ))}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="main-menu"
          onClick={() => {
            setOpen((value) => !value);
            setCustomising(false);
          }}
          className={tabClass({ isActive: open })}
        >
          <NavIcon name="settings" />
          <span>{t('nav.more')}</span>
        </button>
      </nav>
    </div>
  );
}

import type {
  LeftToSpendResponse,
  SpendingKnownResponse,
  WeeklyCheckResponse,
} from '@pennypeak/shared';
import { useEffect, useState } from 'react';
import { lastAnswer } from '../../api/lastAnswer';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { formatDayMonth, localDay } from '../../format';
import { currentMonth, formatMonth, lastDayOfMonth } from '../spending/months';
import { SpendingGuessButton } from './SpendingGuess';
import { QUIET_DAYS } from './spendingKnown';

const PARTS = [
  { key: 'everydayMinor', label: 'home.part.everyday', color: 'var(--part-everyday)' },
  { key: 'billsPaidMinor', label: 'home.part.billsPaid', color: 'var(--part-bills-paid)' },
  { key: 'billsToPayMinor', label: 'home.part.billsToPay', color: 'var(--part-bills-due)' },
  { key: 'goalsMinor', label: 'home.part.goals', color: 'var(--part-goals)' },
] as const satisfies readonly {
  key: keyof LeftToSpendResponse;
  label: MessageKey;
  color: string;
}[];

interface HomeHeroProps {
  month: string;
  /** The month's net (income − expenses) in hundredths, once loaded. */
  netMinor: number | null;
  /** Changes when money moved on this page, so the number is asked for again. */
  version?: number;
  /** Set for people who check their balance weekly (ADR-074). */
  weekly?: WeeklyCheckResponse | null;
  /** Tells the page how well the spending is known. */
  onSpending?: (spending: SpendingKnownResponse | null) => void;
}

/** What is left, shared over the weeks still to come; null in the last week. */
export function perWeek(leftMinor: number, today: string): number | null {
  const last = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0));
  const days = last.getUTCDate() - Number(today.slice(8));
  if (leftMinor <= 0 || days < 7) return null;
  // Three figures are enough for an "about".
  const exact = Math.floor((leftMinor / days) * 7);
  const step = 10 ** Math.max(0, String(exact).length - 3);
  return Math.floor(exact / step) * step;
}

/**
 * The big number of the page (ADR-063). This month: income minus everyday spending, bills (paid or
 * not) and what goals need. An earlier month, or one without income: what was kept.
 */
export function HomeHero({ month, netMinor, version = 0, weekly, onSpending }: HomeHeroProps) {
  const { authedGet } = useAuth();
  const { t } = useT();
  const running = month === currentMonth();
  const path = `/summary/left-to-spend?month=${month}&today=${localDay()}`;
  const [left, setLeft] = useState(() => lastAnswer<LeftToSpendResponse>(path));

  useEffect(() => {
    if (!running) return;
    let active = true;
    authedGet<LeftToSpendResponse>(path)
      .then((response) => {
        if (!active) return;
        setLeft(response);
        onSpending?.(response.incomeMinor > 0 ? (response.spending ?? null) : null);
      })
      // The hero falls back to the net; it never blocks the page.
      .catch(() => active && setLeft(null));
    return () => {
      active = false;
    };
  }, [authedGet, path, running, version, onSpending]);

  const number = 'font-display mt-1 text-4xl font-bold';

  if (!running || !left || left.month !== month || left.incomeMinor <= 0) {
    if (netMinor === null) return null;
    return (
      <div data-testid="home-hero">
        <p className="text-sm">
          {running ? t('home.netMonth') : t('home.kept', { month: formatMonth(month) })}
        </p>
        <p className={number}>{formatMoney(netMinor)}</p>
      </div>
    );
  }

  // An older server does not say how well the spending is known.
  const { known, quietDays } = left.spending ?? { known: 'exact', quietDays: null };

  // Without the start of the month this is not what is left, so it must not look like it (ADR-073).
  if (known === 'unknown') {
    return (
      <div role="group" aria-label={t('home.afterBills')} data-testid="home-hero">
        <p className="text-sm">{t('home.afterBills')}</p>
        <p className={number}>{formatMoney(left.everydayBudgetMinor)}</p>
        <p className="mt-2 text-sm">{t('home.unknownSpent')}</p>
        <SpendingGuessButton onGold />
      </div>
    );
  }

  const amount = formatMoney(Math.abs(left.leftMinor));
  // Who checks weekly is asked for the balance instead, right below.
  const checked = weekly?.active === true;
  const quiet = !checked && quietDays !== null && quietDays >= QUIET_DAYS;
  const today = localDay();
  const week = checked && weekly.result ? perWeek(left.leftMinor, today) : null;

  return (
    <div role="group" aria-label={t('home.left')} data-testid="home-hero">
      <p className="text-sm">{t(left.leftMinor < 0 ? 'home.leftOver' : 'home.left')}</p>
      <p className={number}>{known === 'about' ? t('home.about', { amount }) : amount}</p>
      <div
        aria-hidden="true"
        className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full bg-white/30"
      >
        {PARTS.map((part) => (
          <span
            key={part.key}
            className="pp-part"
            style={{ flexGrow: left[part.key], background: part.color }}
          />
        ))}
        <span className="pp-part" style={{ flexGrow: Math.max(0, left.leftMinor) }} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
        {PARTS.map((part) => (
          <div key={part.key} className="flex flex-wrap items-baseline justify-between gap-x-2">
            <dt className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-sm"
                style={{ background: part.color }}
              />
              {t(part.label)}
            </dt>
            <dd className="font-semibold">{formatMoney(left[part.key])}</dd>
          </div>
        ))}
      </dl>
      {week !== null ? (
        <p className="mt-3 text-sm font-medium">
          {t('week.each', {
            amount: formatMoney(week),
            day: formatDayMonth(lastDayOfMonth(today.slice(0, 7))),
          })}
        </p>
      ) : (
        known === 'about' &&
        !quiet && (
          <p className="mt-3 text-[13px]">
            {t(checked && weekly.result ? 'week.based' : 'home.aboutText')}
          </p>
        )
      )}
      {quiet && (
        <>
          <p className="mt-3 text-sm">{t('home.quiet', { days: quietDays })}</p>
          <SpendingGuessButton onGold />
        </>
      )}
    </div>
  );
}

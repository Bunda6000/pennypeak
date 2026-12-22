import { compareMonths, type MonthlySummary } from '@pennypeak/finance-engine';
import { LoadErrorText } from '../../components/LoadErrorText';
import type { MonthSummaryResponse } from '@pennypeak/shared';
import { useEffect, useRef, useState } from 'react';
import { formatRate } from '../../format';
import { useT } from '../../i18n/translate';
import { getStorageMode } from '../../device/storageMode';
import { useAuth } from '../auth/AuthContext';
import { ChartsSection } from '../charts/ChartsSection';
import { currentMonth, formatMonth, shiftMonth } from '../spending/months';
import { AttentionPanel } from './AttentionPanel';
import { BalanceCheckInPanel } from './BalanceCheckInPanel';
import { HealthScoreCard } from './HealthScoreCard';
import { type HomeTab, HomePanel, HomeTabBar } from './HomeTabs';
import { amountChangeView, rateChangeView, type ChangeView } from './kpi';
import { formatMoney } from '../../money';
import { KpiCard } from './KpiCard';
import { CoachNoteStrip } from './CoachNoteStrip';
import { HomeHero } from './HomeHero';
import { GetStartedCard } from './GetStartedCard';

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; current: MonthlySummary; previous: MonthlySummary };

const toSummary = (response: MonthSummaryResponse): MonthlySummary => ({
  income: response.incomeMinor,
  expenses: response.expensesMinor,
  net: response.netMinor,
  savingsRate: response.savingsRate,
});

/** A month with neither income nor spending has nothing to compare with. */
const hasData = (summary: MonthlySummary) => summary.income > 0 || summary.expenses > 0;

function greetingKey() {
  const hour = new Date().getHours();
  return hour < 12
    ? 'home.greet.morning'
    : hour < 18
      ? 'home.greet.afternoon'
      : 'home.greet.evening';
}

export function HomePage() {
  const { state, authedGet } = useAuth();
  const { t } = useT();
  const onDevice = getStorageMode() === 'device';
  const name =
    state.status === 'authenticated'
      ? (state.user.displayName ?? (onDevice ? t('home.deviceName') : state.user.email))
      : '';

  const thisMonth = currentMonth();
  const [month, setMonth] = useState(thisMonth);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // Phones show one lower section at a time; bills are what needs doing, so they open first.
  const [tab, setTab] = useState<HomeTab>('bills');
  const previousMonth = shiftMonth(month, -1);
  // On phones only income and expenses show first; net and savings rate are one tap away.
  const [showAll, setShowAll] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      authedGet<MonthSummaryResponse>(`/summary?month=${month}`),
      authedGet<MonthSummaryResponse>(`/summary?month=${shiftMonth(month, -1)}`),
    ])
      .then(([current, previous]) => {
        if (active) {
          setLoad({
            status: 'ready',
            current: toSummary(current),
            previous: toSummary(previous),
          });
        }
      })
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, month, attempt]);

  function goTo(next: string) {
    setLoad({ status: 'loading' });
    setMonth(next);
  }

  /** A sideways swipe changes the month: right = earlier, left = later (never past this month). */
  function onTouchEnd(x: number, y: number) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const dx = x - start.x;
    if (Math.abs(dx) < 70 || Math.abs(y - start.y) > 40) return;
    const next = shiftMonth(month, dx > 0 ? -1 : 1);
    if (next <= thisMonth) goTo(next);
  }

  /** The short change line of a card: "▲ +€120 vs Nov", nothing when there is no change to show. */
  const vs = (view: ChangeView | null): ChangeView | undefined =>
    view && view.direction !== 'none'
      ? {
          ...view,
          text: t('kpi.vs', { text: view.text, month: formatMonth(previousMonth).slice(0, 3) }),
        }
      : undefined;

  // A brand-new account: nothing this month or last. The screen then shows only the first steps and
  // the bills, not empty numbers, charts and a score that cannot be worked out yet.
  const fresh =
    month === thisMonth &&
    load.status === 'ready' &&
    !hasData(load.current) &&
    !hasData(load.previous);

  const comparison =
    load.status === 'ready' && hasData(load.previous)
      ? compareMonths(load.current, load.previous)
      : null;

  return (
    <section
      className="mx-auto max-w-md p-4 md:max-w-3xl md:p-6 xl:max-w-6xl"
      onTouchStart={(event) => {
        const touch = event.touches[0];
        touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchEnd={(event) => {
        const touch = event.changedTouches[0];
        if (touch) onTouchEnd(touch.clientX, touch.clientY);
      }}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold sm:text-2xl">
            {t(greetingKey(), { name })}
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            {t('home.stands', { month: formatMonth(month) })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={t('home.prevMonth')}
            onClick={() => goTo(shiftMonth(month, -1))}
            className="min-h-11 min-w-11 rounded-xl border border-gray-300 bg-white px-3"
          >
            ◀
          </button>
          <h2 aria-live="polite" className="min-w-28 text-center text-base font-medium">
            {formatMonth(month)}
          </h2>
          <button
            type="button"
            aria-label={t('home.nextMonth')}
            onClick={() => goTo(shiftMonth(month, 1))}
            disabled={month >= thisMonth}
            className="min-h-11 min-w-11 rounded-xl border border-gray-300 bg-white px-3 disabled:opacity-40"
          >
            ▶
          </button>
        </div>
      </header>

      {month === thisMonth && <GetStartedCard />}

      {!fresh && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <HomeHero
            month={month}
            netMinor={load.status === 'ready' ? load.current.net : null}
            version={attempt}
          />

          {load.status === 'ready' && (
            <div className="grid grid-cols-2 gap-3">
              <KpiCard
                label={t('home.income')}
                value={formatMoney(load.current.income)}
                change={vs(comparison && amountChangeView('income', comparison.income))}
              />
              <KpiCard
                label={t('home.expenses')}
                value={formatMoney(load.current.expenses)}
                change={vs(comparison && amountChangeView('expenses', comparison.expenses))}
              />
              <div className={`contents ${showAll ? '' : 'max-lg:hidden'}`}>
                <KpiCard
                  label={t('home.net')}
                  value={formatMoney(load.current.net)}
                  change={vs(comparison && amountChangeView('net', comparison.net))}
                />
                <KpiCard
                  label={t('home.savingsRate')}
                  value={formatRate(load.current.savingsRate)}
                  change={vs(comparison && rateChangeView(comparison.savingsRate))}
                />
              </div>
              <button
                type="button"
                aria-expanded={showAll}
                onClick={() => setShowAll((value) => !value)}
                className="col-span-2 min-h-11 rounded-xl text-sm font-medium text-emerald-700 lg:hidden"
              >
                {t(showAll ? 'home.hideDetails' : 'home.showDetails')}
              </button>
            </div>
          )}
        </div>
      )}

      {!fresh && month === thisMonth && <CoachNoteStrip enabled />}

      {load.status === 'loading' && (
        <p className="mt-6 text-gray-600" role="status">
          {t('home.loading')}
        </p>
      )}

      {load.status === 'error' && (
        <div role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          <p>
            <LoadErrorText message="home.loadError" />
          </p>
          <button
            type="button"
            onClick={() => {
              setLoad({ status: 'loading' });
              setAttempt((n) => n + 1);
            }}
            className="mt-2 rounded-xl border border-red-300 px-3 py-1.5 hover:bg-red-100"
          >
            {t('home.tryAgain')}
          </button>
        </div>
      )}

      {load.status === 'ready' && !fresh && !comparison && (
        <p className="mt-3 text-xs text-gray-600">
          {t('home.noDataToCompare', { month: formatMonth(previousMonth) })}
        </p>
      )}

      {load.status === 'ready' && !fresh && !hasData(load.current) && (
        <p className="mt-3 text-sm text-gray-600">
          {t('home.nothingYet', { month: formatMonth(month) })}
        </p>
      )}

      {!fresh && <BalanceCheckInPanel key={month} month={month} />}

      {!fresh && <HomeTabBar active={tab} onChange={setTab} />}

      <div className="lg:mt-4 lg:grid lg:grid-cols-2 lg:gap-4">
        <HomePanel id="bills" active={tab}>
          <AttentionPanel onPaid={() => setAttempt((n) => n + 1)} />
        </HomePanel>

        {!fresh && (
          <HomePanel id="health" active={tab}>
            <HealthScoreCard />
          </HomePanel>
        )}
      </div>

      {load.status === 'ready' && !fresh && (
        <HomePanel id="trend" active={tab}>
          <ChartsSection key={`${month}-${attempt}`} month={month} />
        </HomePanel>
      )}
    </section>
  );
}

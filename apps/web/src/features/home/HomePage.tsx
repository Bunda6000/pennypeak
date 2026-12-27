import { compareMonths, type MonthlySummary } from '@pennypeak/finance-engine';
import { LoadErrorText } from '../../components/LoadErrorText';
import type { MonthSummaryResponse, SpendingKnownResponse } from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { useDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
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
import { MonthCard } from './MonthCard';
import { QuoteLine } from '../quotes/QuoteLine';
import { CoachNoteStrip } from './CoachNoteStrip';
import { HomeHero } from './HomeHero';
import { CountryCard } from './CountryCard';
import { QUIET_DAYS } from './spendingKnown';
import { useWeeklyCheck } from './useWeeklyCheck';
import { WeeklyCard } from './WeeklyCard';
import { GetStartedCard } from './GetStartedCard';

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; month: string; current: MonthlySummary; previous: MonthlySummary };

const toSummary = (response: MonthSummaryResponse): MonthlySummary => ({
  income: response.incomeMinor,
  expenses: response.expensesMinor,
  net: response.netMinor,
  savingsRate: response.savingsRate,
});

const summaryPath = (month: string) => `/summary?month=${month}`;

/** The month as it was last seen, if it was. */
function remembered(month: string): Load | null {
  const current = lastAnswer<MonthSummaryResponse>(summaryPath(month));
  const previous = lastAnswer<MonthSummaryResponse>(summaryPath(shiftMonth(month, -1)));
  return (
    current &&
    previous && {
      status: 'ready',
      month,
      current: toSummary(current),
      previous: toSummary(previous),
    }
  );
}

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
  const [load, setLoad] = useState<Load>(() => remembered(thisMonth) ?? { status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useDataChanged(reload);
  const weekly = useWeeklyCheck();
  const [spending, setSpending] = useState<SpendingKnownResponse | null>(null);
  /** Which way the month last changed, so the numbers come in from that side. */
  const [came, setCame] = useState<'left' | 'right' | null>(null);
  // Phones show one lower section at a time; bills are what needs doing, so they open first.
  const [tab, setTab] = useState<HomeTab>('bills');
  // On phones only income and expenses show first; net and savings rate are one tap away.
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      authedGet<MonthSummaryResponse>(summaryPath(month)),
      authedGet<MonthSummaryResponse>(summaryPath(shiftMonth(month, -1))),
    ])
      .then(([current, previous]) => {
        if (active) {
          setLoad({
            status: 'ready',
            month,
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

  /** The numbers on the screen stay until the new month's are here, so nothing goes blank. */
  function goTo(next: string) {
    setCame(next < month ? 'left' : 'right');
    setLoad(
      (current) =>
        remembered(next) ?? (current.status === 'ready' ? current : { status: 'loading' }),
    );
    setMonth(next);
  }

  // What is on the screen: the month asked for, or the one before it while that is on its way.
  const shown = load.status === 'ready' ? load.month : month;
  const waiting = shown !== month;
  const previousMonth = shiftMonth(shown, -1);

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
    <section className="mx-auto max-w-md p-4 md:max-w-3xl md:p-6 xl:max-w-6xl">
      <h1 className="font-display text-xl font-bold sm:text-2xl">{t(greetingKey(), { name })}</h1>

      {month === thisMonth && <CountryCard />}
      {month === thisMonth && <GetStartedCard />}

      <div className="mt-3 grid gap-3 lg:grid-cols-2 lg:gap-4">
        <MonthCard month={month} lastMonth={thisMonth} onChange={goTo}>
          {!fresh && (
            <div
              key={shown}
              aria-busy={waiting}
              className={`transition-opacity ${waiting ? 'opacity-50' : ''} ${came ? `pp-wipe-${came}` : ''}`}
            >
              <HomeHero
                month={shown}
                netMinor={load.status === 'ready' ? load.current.net : null}
                version={attempt}
                weekly={weekly}
                onSpending={setSpending}
              />
            </div>
          )}
        </MonthCard>

        {!fresh && load.status === 'ready' && (
          <div
            className={`grid grid-cols-2 gap-3 transition-opacity ${waiting ? 'opacity-50' : ''}`}
          >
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
              className="col-span-2 min-h-12 rounded-xl text-sm font-medium text-emerald-700 lg:hidden"
            >
              {t(showAll ? 'home.hideDetails' : 'home.showDetails')}
            </button>
          </div>
        )}
      </div>

      {!fresh && month === thisMonth && weekly && (
        <WeeklyCard
          check={weekly}
          // One question at a time: first the rough number, then this. Never to who logs it all.
          offer={
            spending !== null &&
            (spending.known === 'about' ||
              (spending.known === 'exact' && (spending.quietDays ?? 0) >= QUIET_DAYS))
          }
        />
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
              reload();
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
          {t('home.nothingYet', { month: formatMonth(shown) })}
        </p>
      )}

      {!fresh && !weekly?.active && <BalanceCheckInPanel key={month} month={month} />}

      {!fresh && <HomeTabBar active={tab} onChange={setTab} />}

      <div className="lg:mt-4 lg:grid lg:grid-cols-2 lg:gap-4">
        <HomePanel id="bills" active={tab}>
          <AttentionPanel onPaid={reload} />
        </HomePanel>

        {!fresh && (
          <HomePanel id="health" active={tab}>
            <HealthScoreCard />
          </HomePanel>
        )}
      </div>

      {load.status === 'ready' && !fresh && (
        <HomePanel id="trend" active={tab}>
          <ChartsSection month={month} version={attempt} />
        </HomePanel>
      )}

      <QuoteLine />
    </section>
  );
}

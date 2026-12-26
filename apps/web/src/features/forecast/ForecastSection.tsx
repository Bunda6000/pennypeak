import type { ForecastResponse, HistoryMonthResponse } from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { useDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
import { LoadErrorText } from '../../components/LoadErrorText';
import { formatDayMonth } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { Expand } from '../../motion/Expand';
import { useAuth } from '../auth/AuthContext';
import { SavingsTrend } from '../charts/SavingsTrend';
import { formatMonth } from '../spending/months';
import { ScenarioPanel } from './ScenarioPanel';

const HORIZONS = [3, 6, 12, 24] as const;
const DEFAULT_HORIZON = 12;
const path = (months: number) => `/forecast?months=${months}`;

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; months: number; data: ForecastResponse };

function remembered(months: number): Load | null {
  const data = lastAnswer<ForecastResponse>(path(months));
  return data && { status: 'ready', months, data };
}

/** Phase 3: where the money goes if things stay as they are, and what a change would do. */
export function ForecastSection() {
  const { authedGet } = useAuth();
  const { t } = useT();
  const [months, setMonths] = useState<number>(DEFAULT_HORIZON);
  const [load, setLoad] = useState<Load>(
    () => remembered(DEFAULT_HORIZON) ?? { status: 'loading' },
  );
  const [attempt, setAttempt] = useState(0);
  useDataChanged(useCallback(() => setAttempt((n) => n + 1), []));
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let active = true;
    authedGet<ForecastResponse>(path(months))
      .then((data) => active && setLoad({ status: 'ready', months, data }))
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, months, attempt]);

  const ready = load.status === 'ready' ? load : null;
  const data = ready?.data ?? null;
  const forecast = data?.forecast ?? null;
  const chartMonths: HistoryMonthResponse[] =
    forecast?.months.map((m) => ({
      month: m.month,
      incomeMinor: m.incomeMinor,
      expensesMinor: m.expensesMinor,
      netMinor: m.netMinor,
      cumulativeNetMinor: m.cumulativeNetMinor,
      savingsRate: m.incomeMinor === 0 ? null : m.netMinor / m.incomeMinor,
    })) ?? [];

  return (
    <section
      id="forecast"
      aria-labelledby="forecast-title"
      className="mt-6 scroll-mt-20 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
    >
      <h2 id="forecast-title" className="font-display text-base font-semibold">
        {t('forecast.title')}
      </h2>

      {data?.readyOn && (
        <>
          <p className="mt-2 font-medium">
            {t('ready.title', { day: formatDayMonth(data.readyOn) })}
          </p>
          <p className="mt-1 text-sm text-gray-600">{t('ready.forecast')}</p>
        </>
      )}

      <div
        role="group"
        aria-label={t('forecast.horizons')}
        hidden={Boolean(data?.readyOn)}
        className="mt-2 grid grid-cols-4 gap-2 [&[hidden]]:hidden"
      >
        {HORIZONS.map((h) => (
          <button
            key={h}
            type="button"
            aria-pressed={months === h}
            aria-label={t('forecast.months', { n: h })}
            onClick={() => {
              // The numbers on the screen stay until the new ones are here.
              setLoad(
                (now) => remembered(h) ?? (now.status === 'ready' ? now : { status: 'loading' }),
              );
              setMonths(h);
            }}
            className="min-h-12 rounded-xl border border-gray-300 text-sm font-medium aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50"
          >
            {t('forecast.monthsShort', { n: h })}
          </button>
        ))}
      </div>

      {load.status === 'loading' && (
        <p role="status" className="mt-4 text-gray-600">
          {t('forecast.calculating')}
        </p>
      )}
      {load.status === 'error' && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          <LoadErrorText message="forecast.loadError" />{' '}
          <button
            type="button"
            className="ml-1 inline-flex min-h-12 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('home.tryAgain')}
          </button>
        </p>
      )}

      {ready && data && forecast && (
        <div
          key={ready.months}
          aria-busy={ready.months !== months}
          className={`pp-wipe-left text-sm ${ready.months === months ? '' : 'opacity-50'}`}
        >
          <p className="mt-4">
            {t('forecast.summaryA', { months: ready.months })}{' '}
            <strong>{formatMoney(forecast.totalNetMinor)}</strong>
            {forecast.endBalanceMinor !== null && (
              <>
                {t('forecast.summaryB')} <strong>{formatMoney(forecast.endBalanceMinor)}</strong>
              </>
            )}
            .
          </p>
          <div className="mt-3">
            <SavingsTrend months={chartMonths} month={chartMonths.at(-1)?.month ?? '2026-01'} />
          </div>
          <p className="mt-3 text-gray-600">
            {t('forecast.basisA', {
              income: formatMoney(forecast.totalIncomeMinor),
              usual: formatMoney(data.usualExpensesMinor),
            })}
            {data.basedOnMonths.length > 0
              ? t('forecast.basisAverage', {
                  months: data.basedOnMonths.map((m) => formatMonth(m)).join(', '),
                })
              : t('forecast.basisNone')}
            .
            {data.startingBalanceMinor === null
              ? t('forecast.balanceNone')
              : t('forecast.balanceFrom', { month: formatMonth(data.startingBalanceFrom!) })}
          </p>

          <button
            type="button"
            aria-expanded={asking}
            onClick={() => setAsking(!asking)}
            className="mt-3 min-h-12 w-full rounded-xl border border-emerald-700 px-4 text-sm font-semibold text-emerald-700"
          >
            {t('forecast.whatIfOpen')}
          </button>
        </div>
      )}
      {/* Outside the block above, so what was typed stays when the months change. */}
      {ready && forecast && (
        <Expand open={asking}>
          <ScenarioPanel months={months} />
        </Expand>
      )}
    </section>
  );
}

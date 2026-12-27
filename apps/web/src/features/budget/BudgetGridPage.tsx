import type { BudgetGridResponse } from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { useEffect, useState } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { getCurrency } from '../../money';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { currentMonth } from '../spending/months';
import { GridTable } from './GridTable';

type Load =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; grid: BudgetGridResponse };
const FIRST_YEAR = 2000;

/** NM-27b: the year at a glance, groups by twelve months, planned against actual. */
export function BudgetGridPage() {
  const { authedGet } = useAuth();
  const { t } = useT();
  const thisYear = Number(currentMonth().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    authedGet<BudgetGridResponse>(`/budget?year=${year}`)
      .then((grid) => active && setLoad({ status: 'ready', grid }))
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, year, attempt]);

  function goTo(next: number) {
    setLoad({ status: 'loading' });
    setYear(next);
  }

  return (
    <section className="mx-auto max-w-6xl p-4">
      <PageHeader backTo="/spending" backLabel={t('spend.back')} title={t('grid.title')} />
      <p className="mt-1 text-sm text-gray-600">{t('grid.intro')}</p>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={t('grid.prevYear')}
            onClick={() => goTo(year - 1)}
            disabled={year <= FIRST_YEAR}
            className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 disabled:opacity-40"
          >
            ◀
          </button>
          <h2 aria-live="polite" className="min-w-16 text-center text-lg font-medium">
            {year}
          </h2>
          <button
            type="button"
            aria-label={t('grid.nextYear')}
            onClick={() => goTo(year + 1)}
            disabled={year >= thisYear}
            className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 disabled:opacity-40"
          >
            ▶
          </button>
        </div>
      </div>

      {load.status === 'loading' && (
        <p className="mt-6 text-gray-600" role="status">
          {t('home.loading')}
        </p>
      )}

      {load.status === 'error' && (
        <div role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          <p>
            <LoadErrorText message="grid.loadError" />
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

      {load.status === 'ready' && (
        <>
          <GridTable grid={load.grid} />
          <p className="mt-3 text-xs text-gray-600">{t('grid.note', { unit: getCurrency() })}</p>
        </>
      )}
    </section>
  );
}

import type { HistoryResponse, MonthBreakdownResponse } from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { useT } from '../../i18n/translate';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { CategoryDonut } from './CategoryDonut';
import { IncomeExpensesChart } from './IncomeExpensesChart';
import { SavingsTrend } from './SavingsTrend';
import { TopExpenses } from './TopExpenses';

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; month: string; breakdown: MonthBreakdownResponse; history: HistoryResponse };

interface Props {
  /** The month shown, "YYYY-MM"; the history ends at it. */
  month: string;
  /** Changes when money moved on the page, so the charts are asked for again. */
  version?: number;
}

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-2xl border border-gray-200 bg-white shadow-sm p-4">
    <h3 className="mb-3 text-base font-medium">{title}</h3>
    {children}
  </section>
);

/** The dashboard charts. Loads its own data, so a problem here never hides the numbers above. */
export function ChartsSection({ month, version = 0 }: Props) {
  const { authedGet } = useAuth();
  const { t } = useT();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([
      authedGet<MonthBreakdownResponse>(`/insights/breakdown?month=${month}`),
      authedGet<HistoryResponse>(`/insights/history?month=${month}`),
    ])
      .then(([breakdown, history]) => {
        if (active) setLoad({ status: 'ready', month, breakdown, history });
      })
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, month, version, attempt]);

  if (load.status === 'loading') {
    return (
      <p className="mt-6 text-sm text-gray-600" aria-live="polite">
        {t('ch.loading')}
      </p>
    );
  }
  if (load.status === 'error') {
    return (
      <div role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
        <p>
          <LoadErrorText message="ch.loadError" />
        </p>
        <button
          type="button"
          onClick={() => {
            setLoad({ status: 'loading' });
            setAttempt((n) => n + 1);
          }}
          className="mt-2 rounded-xl border border-red-300 px-3 py-1.5 hover:bg-red-100"
        >
          {t('ch.retry')}
        </button>
      </div>
    );
  }
  return (
    // The charts of the month before stay until the new ones are here, then wipe in.
    <div
      key={load.month}
      className={`pp-wipe-left mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 ${load.month === month ? '' : 'opacity-50'}`}
    >
      <Card title={t('ch.spending')}>
        <CategoryDonut categories={load.breakdown.categories} month={load.month} />
      </Card>
      <Card title={t('ch.incomeVsExp')}>
        <IncomeExpensesChart months={load.history.months} month={load.month} />
      </Card>
      <Card title={t('ch.trend')}>
        <SavingsTrend months={load.history.months} month={load.month} />
      </Card>
      <Card title={t('ch.top')}>
        <TopExpenses transactions={load.breakdown.top} month={load.month} />
      </Card>
    </div>
  );
}

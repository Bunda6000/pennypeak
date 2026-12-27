import { isHigh } from '@pennypeak/finance-engine';
import type {
  CategoryHistoryResponse,
  GoalsResponse,
  MonthTransactionsResponse,
} from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
import { LoadErrorText } from '../../components/LoadErrorText';
import { PageHeader } from '../../components/PageHeader';
import { formatDayMonth, localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { expensesOf } from './CategoriesTab';
import { spentText, stateText } from './categoryState';
import { LimitBox } from './LimitBox';
import { formatMonth, shortMonth } from './months';

const SHOWN = 5;

/** The last months as columns, with the amount on each and a line at the usual. */
function Months({ data }: { data: CategoryHistoryResponse }) {
  const { t } = useT();
  const usual = data.category.usualMonthMinor;
  const most = Math.max(1, usual ?? 0, ...data.months.map((m) => m.amountMinor));
  const short = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
  return (
    <section
      aria-labelledby="months-title"
      className="mt-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
    >
      <h2 id="months-title" className="font-semibold">
        {t('spend.months')}
      </h2>
      <p className="mt-1 text-sm text-gray-600">
        {usual !== null
          ? t('spend.usualMonth', { amount: formatMoney(usual) })
          : t('spend.noUsual')}
      </p>
      <ol className="mt-4 grid grid-cols-6 gap-2">
        {data.months.map((m) => {
          const running = m.month === data.month;
          return (
            <li key={m.month} className="flex flex-col items-center text-xs">
              <span className="sr-only">
                {formatMonth(m.month)}: {formatMoney(m.amountMinor)}
              </span>
              <span aria-hidden="true" className="text-gray-600">
                {m.amountMinor > 0 ? short.format(m.amountMinor / 100) : '–'}
              </span>
              <span aria-hidden="true" className="mt-1 flex h-20 w-full items-end">
                <span
                  className={`w-full rounded-t-md ${running ? 'bg-emerald-500' : 'bg-gray-300'}`}
                  style={{ height: `${(m.amountMinor / most) * 100}%` }}
                />
              </span>
              <span
                aria-hidden="true"
                className={`mt-1 ${running ? 'font-semibold' : 'text-gray-600'}`}
              >
                {shortMonth(m.month)}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

type Load =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: CategoryHistoryResponse };

/** One category: how it compares, its months, a limit, and what is in it (ADR-075). */
export function CategorySpendingPage() {
  const { categoryId = '' } = useParams();
  const { authedGet, authedSend } = useAuth();
  const { t, category: label } = useT();
  const path = `/spending/${categoryId}?today=${localDay()}`;
  const [load, setLoad] = useState<Load>(() => {
    const data = lastAnswer<CategoryHistoryResponse>(path);
    return data ? { status: 'ready', data } : { status: 'loading' };
  });
  const [goals, setGoals] = useState(() => lastAnswer<GoalsResponse>('/goals')?.goals ?? []);
  const [expenses, setExpenses] = useState<MonthTransactionsResponse | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useDataChanged(reload);

  useEffect(() => {
    let active = true;
    authedGet<CategoryHistoryResponse>(path)
      .then((data) => {
        if (active) setLoad({ status: 'ready', data });
        return authedGet<MonthTransactionsResponse>(
          `/transactions?month=${data.month}&categoryIds=${categoryId}`,
        ).then(
          (list) => active && setExpenses(list),
          () => undefined,
        );
      })
      .catch(() => active && setLoad({ status: 'error' }));
    // The goals only say what a limit would bring; without them the page still works.
    authedGet<GoalsResponse>('/goals')
      .then((data) => active && setGoals(data.goals))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authedGet, path, categoryId, attempt]);

  const data = load.status === 'ready' ? load.data : null;
  const text = data ? stateText(data.category, t, true) : '';

  return (
    <section className="mx-auto max-w-md p-4 md:max-w-3xl">
      <PageHeader
        backTo="/spending"
        backLabel={t('spend.back')}
        title={data ? label(data.category.categoryName) : ''}
      />
      {load.status === 'loading' && (
        <p role="status" className="mt-4 text-gray-600">
          {t('home.loading')}
        </p>
      )}
      {load.status === 'error' && (
        <div role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          <LoadErrorText message="spend.loadError" />
          <button
            type="button"
            onClick={() => {
              setLoad({ status: 'loading' });
              reload();
            }}
            className="mt-2 block min-h-12 rounded-xl border border-red-300 px-4 hover:bg-red-100"
          >
            {t('home.tryAgain')}
          </button>
        </div>
      )}
      {data && (
        <>
          <p className="mt-2 text-sm text-gray-600">
            {t('spend.soFar', { month: formatMonth(data.month) })}
          </p>
          <p className="font-display text-4xl font-bold">{spentText(data.category, t)}</p>
          {data.category.limitMinor === null && text && (
            <p
              className={`mt-1 ${isHigh(data.category) ? 'font-medium text-amber-800' : 'text-gray-600'}`}
            >
              {text}
            </p>
          )}
          <LimitBox
            key={categoryId}
            data={data}
            goals={goals}
            onSave={async (limitMinor) => {
              const next = await authedSend<CategoryHistoryResponse>(
                'PUT',
                `/spending/${categoryId}/limit?today=${localDay()}`,
                { limitMinor },
              );
              setLoad({ status: 'ready', data: next });
            }}
          />
          <Months data={data} />
          <section className="mt-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">{t('spend.thisMonth')}</h2>
              {expenses && expenses.transactions.length > SHOWN && (
                <Link
                  to={expensesOf(categoryId)}
                  className="-my-2 inline-flex min-h-12 items-center text-sm font-medium text-emerald-700"
                >
                  {t('spend.seeExpenses')}
                </Link>
              )}
            </div>
            {expenses && expenses.transactions.length === 0 && (
              <p className="mt-1 text-sm text-gray-600">{t('spend.noneYet')}</p>
            )}
            <ul className="mt-1 divide-y divide-gray-100">
              {expenses?.transactions.slice(0, SHOWN).map((e) => (
                <li key={e.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate">
                    {e.kind === 'weekly'
                      ? t('sort.weekTo', { day: formatDayMonth(e.occurredOn) })
                      : formatDayMonth(e.occurredOn)}
                    {e.note && ` · ${e.note}`}
                  </span>
                  <span className="shrink-0 font-medium">{formatMoney(e.amountMinor)}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </section>
  );
}

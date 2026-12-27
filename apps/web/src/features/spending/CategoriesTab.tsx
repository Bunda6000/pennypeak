import { byAttention, isHigh, MIN_COMPARE_DAY } from '@pennypeak/finance-engine';
import type {
  CategorySpendingResponse,
  MonthSpendingResponse,
  WeeksToSortResponse,
} from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
import { LoadErrorText } from '../../components/LoadErrorText';
import { formatDayMonth, localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { ChartsSection } from '../charts/ChartsSection';
import { mostlyUnsorted, spentText, stateText } from './categoryState';
import { SortSheet } from './SortSheet';
import { currentMonth, formatMonth, shiftMonth } from './months';

/** One category: the amount as a bar, and a line where the usual or the limit is. */
function Row({
  category,
  widest,
  running,
}: {
  category: CategorySpendingResponse;
  widest: number;
  running: boolean;
}) {
  const { t, category: label } = useT();
  const high = isHigh(category);
  const mark = category.limitMinor ?? category.usualByNowMinor;
  const share = (minor: number) => `${Math.min(100, (minor / widest) * 100)}%`;
  const text = stateText(category, t, running);
  return (
    <li>
      <Link
        to={`/spending/${category.categoryId}`}
        className="block min-h-12 px-4 py-3 hover:bg-gray-50"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate font-medium">{label(category.categoryName)}</span>
          <span className="shrink-0 font-semibold">{spentText(category, t)}</span>
        </span>
        <span aria-hidden="true" className="relative mt-2 block h-2 rounded-full bg-gray-100">
          <span
            className={`absolute inset-y-0 left-0 rounded-full ${high ? 'bg-amber-600' : 'bg-gray-400'}`}
            style={{ width: share(category.spentMinor) }}
          />
          {mark !== null && mark > 0 && (
            <span
              className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-gray-900"
              style={{ left: share(mark) }}
            />
          )}
        </span>
        {text && (
          <span
            className={`mt-1.5 block text-sm ${high ? 'font-medium text-amber-800' : 'text-gray-600'}`}
          >
            {text}
          </span>
        )}
      </Link>
    </li>
  );
}

type Load =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: MonthSpendingResponse };

const pathOf = (month: string) => `/spending?month=${month}&today=${localDay()}`;
const remembered = (month: string): Load | null => {
  const data = lastAnswer<MonthSpendingResponse>(pathOf(month));
  return data && { status: 'ready', data };
};
export const expensesOf = (categoryId: string) => `/spending?tab=expenses&category=${categoryId}`;

/** What the money goes on, category by category (ADR-075); the charts are below. */
export function CategoriesTab() {
  const { authedGet } = useAuth();
  const { t } = useT();
  const thisMonth = currentMonth();
  const [month, setMonth] = useState(thisMonth);
  const [load, setLoad] = useState<Load>(() => remembered(month) ?? { status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();
  const [sorting, setSorting] = useState<WeeksToSortResponse | null>(null);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useDataChanged(reload);

  useEffect(() => {
    let active = true;
    authedGet<MonthSpendingResponse>(pathOf(month))
      .then((data) => active && setLoad({ status: 'ready', data }))
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, month, attempt]);

  /** Week by week in one place; what is not from a weekly check is sorted in the list. */
  async function sort(categoryId: string) {
    const answer = await authedGet<WeeksToSortResponse>('/weekly-check/sort').catch(() => null);
    if (answer && answer.weeks.length > 0) setSorting(answer);
    else void navigate(expensesOf(categoryId));
  }

  function goTo(next: string) {
    // The month on the screen stays until the next one is here.
    setLoad((now) => remembered(next) ?? (now.status === 'ready' ? now : { status: 'loading' }));
    setMonth(next);
  }

  const data = load.status === 'ready' ? load.data : null;
  const shown = data?.month ?? month;
  const running = shown === thisMonth;
  const most = data !== null && mostlyUnsorted(data);
  const rows = data ? byAttention(data.categories) : [];
  const widest = Math.max(
    1,
    ...rows.map((c) => Math.max(c.spentMinor, c.limitMinor ?? c.usualByNowMinor ?? 0)),
  );
  const compared = rows.some((c) => c.limitMinor !== null || c.usualByNowMinor !== null);
  const step = 'min-h-12 min-w-12 rounded-xl text-lg hover:bg-gray-50 disabled:opacity-30';

  return (
    <>
      <div className="mt-4 flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-1 shadow-sm">
        <button
          type="button"
          aria-label={t('home.prevMonth')}
          onClick={() => goTo(shiftMonth(month, -1))}
          className={step}
        >
          ‹
        </button>
        <div aria-live="polite" className="py-2 text-center">
          <p className="text-sm text-gray-600">
            {running ? t('spend.soFar', { month: formatMonth(shown) }) : formatMonth(shown)}
          </p>
          {data && (
            <p className="font-display text-2xl font-bold">{formatMoney(data.everydayMinor)}</p>
          )}
          <p className="text-xs text-gray-600">{t('spend.withoutBills')}</p>
        </div>
        <button
          type="button"
          aria-label={t('home.nextMonth')}
          disabled={month >= thisMonth}
          onClick={() => goTo(shiftMonth(month, 1))}
          className={step}
        >
          ›
        </button>
      </div>

      {load.status === 'loading' && (
        <p role="status" className="mt-6 text-gray-600">
          {t('home.loading')}
        </p>
      )}
      {load.status === 'error' && (
        <div role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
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

      {data && most && (
        <section className="mt-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <h2 className="font-semibold">{t('spend.mostUnsorted')}</h2>
          <p className="mt-1 text-sm text-gray-600">
            {t('spend.mostUnsortedText', { amount: formatMoney(data.unsortedMinor) })}
          </p>
          {data.unsortedCategoryId && (
            <button
              type="button"
              onClick={() => void sort(data.unsortedCategoryId!)}
              className="mt-3 inline-flex min-h-12 items-center rounded-xl bg-emerald-700 px-4 font-semibold text-white shadow-sm hover:bg-emerald-800"
            >
              {t('spend.sort')}
            </button>
          )}
        </section>
      )}

      {sorting && <SortSheet data={sorting} onClose={() => setSorting(null)} />}

      {data && data.everydayMinor === 0 && rows.length === 0 && (
        <p className="mt-6 text-sm text-gray-600">
          {t('spend.none', { month: formatMonth(shown) })}
        </p>
      )}

      {data && (rows.length > 0 || data.unsortedMinor > 0) && (
        <ul
          aria-label={t('spend.tab.categories')}
          className={`mt-3 divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-opacity ${shown === month ? '' : 'opacity-50'}`}
        >
          {rows.map((c) => (
            <Row key={c.categoryId} category={c} widest={widest} running={running} />
          ))}
          {data.unsortedMinor > 0 && (
            <li>
              <Link
                to={data.unsortedCategoryId ? expensesOf(data.unsortedCategoryId) : '/spending'}
                className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-gray-600 hover:bg-gray-50"
              >
                <span>{t('spend.unsorted')}</span>
                <span className="font-semibold">{formatMoney(data.unsortedMinor)}</span>
              </Link>
            </li>
          )}
        </ul>
      )}

      {data && rows.length > 0 && (
        <p className="mt-2 text-xs text-gray-600">
          {data.readyOn
            ? t('spend.readyOn', { day: formatDayMonth(data.readyOn) })
            : running && data.usualFrom.length > 0 && data.day < MIN_COMPARE_DAY
              ? t('spend.early', {
                  day: formatDayMonth(`${shown}-${String(MIN_COMPARE_DAY).padStart(2, '0')}`),
                })
              : compared
                ? t('spend.line')
                : ''}
        </p>
      )}

      {data && (
        <>
          <h2 className="mt-8 font-display text-base font-semibold">{t('spend.trends')}</h2>
          <ChartsSection month={month} version={attempt} />
          <Link
            to="/budget"
            className="mt-4 flex min-h-12 items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 font-medium shadow-sm hover:bg-gray-50"
          >
            {t('spend.year')}
            <span aria-hidden="true">›</span>
          </Link>
        </>
      )}
    </>
  );
}

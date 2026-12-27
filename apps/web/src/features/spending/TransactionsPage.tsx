import { LoadErrorText } from '../../components/LoadErrorText';
import { errorText } from '../../api/errorMessage';
import type {
  CategoriesResponse,
  MonthTransactionsResponse,
  TransactionResponse,
} from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { useDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
import { Link } from 'react-router';
import { ApiError } from '../../api/client';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import type { ExpenseValues } from './ExpenseForm';
import { currentMonth, formatMonth, shiftMonth } from './months';
import { useUndoable } from '../../components/useUndoable';
import { TransactionItem } from './TransactionItem';
import { headerButton, PageHeader } from '../../components/PageHeader';
import { MultiSelect } from '../../components/MultiSelect';
import { useT } from '../../i18n/translate';

type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

const listPath = (month: string, categoryIds: readonly string[]) =>
  `/transactions?month=${month}${categoryIds.length > 0 ? `&categoryIds=${categoryIds.join(',')}` : ''}`;

function remembered(month: string, ids: readonly string[]): Load<MonthTransactionsResponse> | null {
  const data = lastAnswer<MonthTransactionsResponse>(listPath(month, ids));
  return data && { status: 'ready', data };
}

interface TransactionsPageProps {
  embedded?: boolean;
  /** Opens with only this category. */
  categoryId?: string;
}

export function TransactionsPage({ embedded = false, categoryId }: TransactionsPageProps = {}) {
  const { authedGet, authedSend } = useAuth();
  const { category: label, t } = useT();
  const thisMonth = currentMonth();
  const [month, setMonth] = useState(thisMonth);
  const [categoryIds, setCategoryIds] = useState<string[]>(() => (categoryId ? [categoryId] : []));
  const [list, setList] = useState<Load<MonthTransactionsResponse>>(
    () => remembered(thisMonth, categoryIds) ?? { status: 'loading' },
  );
  const [categories, setCategories] = useState<Load<CategoriesResponse>>({ status: 'loading' });
  const [listAttempt, setListAttempt] = useState(0);
  const [categoriesAttempt, setCategoriesAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    authedGet<MonthTransactionsResponse>(listPath(month, categoryIds))
      .then((data) => active && setList({ status: 'ready', data }))
      .catch(() => active && setList({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, month, categoryIds, listAttempt]);

  useEffect(() => {
    let active = true;
    // Archived categories too: old expenses can still belong to them.
    authedGet<CategoriesResponse>('/categories?includeArchived=true')
      .then((data) => active && setCategories({ status: 'ready', data }))
      .catch(() => active && setCategories({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, categoriesAttempt]);

  const reload = useCallback(() => setListAttempt((n) => n + 1), []);
  useDataChanged(reload);

  function goTo(next: string) {
    // The month on the screen stays until the next one is here.
    setList(
      (now) =>
        remembered(next, categoryIds) ?? (now.status === 'ready' ? now : { status: 'loading' }),
    );
    setProblem(null);
    setMonth(next);
  }

  async function edit(id: string, values: ExpenseValues) {
    await authedSend('PATCH', `/transactions/${id}`, {
      categoryId: values.categoryId,
      amountMinor: values.amountMinor,
      occurredOn: values.occurredOn,
      note: values.note ?? null,
    });
    setProblem(null);
    reload();
  }

  const undoable = useUndoable();

  /** An expense that paid a bill goes away by undoing the payment, so the bill is open again. */
  async function remove({ id, billId }: TransactionResponse) {
    try {
      if (billId) await authedSend('POST', `/bills/${billId}/undo-payment`, {});
      else await authedSend('DELETE', `/transactions/${id}`);
      setProblem(null);
    } catch (error) {
      // Already gone (for example deleted on another device): the refreshed list shows that.
      if (!(error instanceof ApiError && error.status === 404)) {
        setProblem(errorText(error, t, 'exp.deleteFailed'));
      }
    }
    reload();
  }

  const groups = categories.status === 'ready' ? categories.data.groups : [];

  return (
    <section className={embedded ? '' : 'mx-auto max-w-md md:max-w-3xl p-4 md:p-6'}>
      {!embedded && (
        <>
          <PageHeader
            backTo="/"
            backLabel={t('exp.back')}
            title={t('exp.title')}
            actions={
              <Link
                to="/expenses/new"
                aria-label={t('exp.addTitle')}
                title={t('exp.addTitle')}
                className={headerButton}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </Link>
            }
          />
        </>
      )}

      <div className="mt-4 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label={t('exp.prevMonth')}
          onClick={() => goTo(shiftMonth(month, -1))}
          disabled={editing}
          className="size-12 rounded-xl border border-gray-300 bg-white disabled:opacity-40"
        >
          ◀
        </button>
        <h2 aria-live="polite" className="text-lg font-medium">
          {formatMonth(month)}
        </h2>
        <button
          type="button"
          aria-label={t('exp.nextMonth')}
          onClick={() => goTo(shiftMonth(month, 1))}
          disabled={editing || month >= thisMonth}
          className="size-12 rounded-xl border border-gray-300 bg-white disabled:opacity-40"
        >
          ▶
        </button>
      </div>

      <div className="mt-4">
        <MultiSelect
          label={t('exp.filter')}
          options={groups.flatMap((group) =>
            group.categories.map((category) => ({
              value: category.id,
              group: label(group.name),
              label: category.archived
                ? `${label(category.name)} ${t('category.archivedSuffix')}`
                : label(category.name),
            })),
          )}
          value={categoryIds}
          onChange={(next) => {
            setList({ status: 'loading' });
            setCategoryIds(next);
          }}
          emptyText={t('category.allCategories')}
          manyText={(n) => t('category.many', { n })}
          removeLabel={(name) => t('category.remove', { name })}
          disabled={editing || categories.status !== 'ready'}
        />
        {categories.status === 'error' && (
          <p className="mt-1 text-sm text-red-700">
            <LoadErrorText message="exp.categoriesError" />{' '}
            <button
              type="button"
              className="ml-1 inline-flex min-h-10 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
              onClick={() => {
                setCategories({ status: 'loading' });
                setCategoriesAttempt((n) => n + 1);
              }}
            >
              {t('home.tryAgain')}
            </button>
          </p>
        )}
      </div>

      {problem && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {problem}
        </p>
      )}

      {list.status === 'loading' && (
        <p className="mt-6 text-gray-600" role="status">
          {t('home.loading')}
        </p>
      )}

      {list.status === 'error' && (
        <div role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          <p>
            <LoadErrorText message="exp.loadExpensesError" />
          </p>
          <button
            type="button"
            onClick={() => {
              setList({ status: 'loading' });
              reload();
            }}
            className="mt-2 rounded-xl border border-red-300 px-3 py-1.5 hover:bg-red-100"
          >
            {t('home.tryAgain')}
          </button>
        </div>
      )}

      {list.status === 'ready' && (
        <>
          <p className="mt-6 text-sm text-gray-600">
            {categoryIds.length === 0
              ? t('exp.total')
              : categoryIds.length === 1
                ? t('exp.totalCategory')
                : t('exp.totalCategories')}
          </p>
          <p className="text-xl font-semibold" data-testid="month-total">
            {formatMoney(list.data.totalMinor)}
          </p>

          {list.data.transactions.length === 0 ? (
            <p className="mt-4 text-sm text-gray-600">
              {t('exp.noneIn', { month: formatMonth(list.data.month) })}
            </p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
              {list.data.transactions
                .filter((transaction) => transaction.id !== undoable.hiddenId)
                .map((transaction) => (
                  <TransactionItem
                    key={transaction.id}
                    transaction={transaction}
                    groups={groups}
                    locked={editing}
                    onEditing={setEditing}
                    onEdit={(values) => edit(transaction.id, values)}
                    onDelete={() => remove(transaction)}
                    onSwipeDelete={() =>
                      undoable.defer({
                        id: transaction.id,
                        message: t(transaction.billId ? 'bills.undoneToast' : 'exp.deletedToast'),
                        commit: () => remove(transaction),
                      })
                    }
                    onCategoryUnavailable={() => setCategoriesAttempt((n) => n + 1)}
                  />
                ))}
            </ul>
          )}
        </>
      )}
      {undoable.toast}
    </section>
  );
}

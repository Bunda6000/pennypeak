import {
  type CategoriesResponse,
  type TransactionKind,
  type TransactionResponse,
  type TransactionsResponse,
} from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatMoney } from '../../money';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { ExpenseForm, type ExpenseValues } from './ExpenseForm';
import { recentCategories } from './recentCategories';
import { RecentExpenses } from './RecentExpenses';

type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

const RECENT = 10;
/** The default category that cash withdrawals are booked under (Banks → Cash withdrawal). */
const WITHDRAWAL_CATEGORY = 'Cash withdrawal';

export function AddExpensePage() {
  const { authedGet, authedSend } = useAuth();
  const { t, category: label } = useT();
  const [params] = useSearchParams();
  const [categories, setCategories] = useState<Load<CategoriesResponse>>({ status: 'loading' });
  const [recent, setRecent] = useState<Load<TransactionsResponse>>({ status: 'loading' });
  const [categoriesAttempt, setCategoriesAttempt] = useState(0);
  const [recentAttempt, setRecentAttempt] = useState(0);
  const [kind, setKind] = useState<TransactionKind>(
    params.get('kind') === 'cash' ? 'cash_withdrawal' : 'expense',
  );
  const [saved, setSaved] = useState<TransactionResponse | null>(null);

  useEffect(() => {
    let active = true;
    authedGet<CategoriesResponse>('/categories')
      .then((data) => active && setCategories({ status: 'ready', data }))
      .catch(() => active && setCategories({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, categoriesAttempt]);

  useEffect(() => {
    let active = true;
    authedGet<TransactionsResponse>(`/transactions?limit=${RECENT}`)
      .then((data) => active && setRecent({ status: 'ready', data }))
      .catch(() => active && setRecent({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, recentAttempt]);

  /** In cash withdrawal mode the withdrawal category is selected for you, if it still exists. */
  const preferredCategoryId = useMemo(() => {
    if (kind !== 'cash_withdrawal' || categories.status !== 'ready') return '';
    const found = categories.data.groups
      .flatMap((group) => group.categories)
      .find((category) => category.name === WITHDRAWAL_CATEGORY);
    return found?.id ?? '';
  }, [kind, categories]);

  const quickCategories = useMemo(
    () => (recent.status === 'ready' ? recentCategories(recent.data.transactions, label) : []),
    [recent, label],
  );

  async function save(values: ExpenseValues) {
    const expense = await authedSend<TransactionResponse>('POST', '/transactions', {
      ...values,
      ...(kind === 'cash_withdrawal' ? { kind } : {}),
    });
    setSaved(expense);
    setRecentAttempt((n) => n + 1);
  }

  return (
    <section className="mx-auto max-w-md p-4 md:p-6">
      <div className="flex items-center justify-between">
        <Link to="/bills?tab=expenses" className="text-sm text-emerald-700 underline">
          {t('exp.backBills')}
        </Link>
      </div>
      <h1 className="mt-3 font-display text-xl font-bold sm:text-2xl">{t('exp.addTitle')}</h1>

      {categories.status === 'loading' && (
        <p className="mt-6 text-gray-600" role="status">
          {t('exp.loadingCategories')}
        </p>
      )}

      {categories.status === 'error' && (
        <div role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          <p>
            <LoadErrorText message="exp.categoriesError" />
          </p>
          <button
            type="button"
            onClick={() => {
              setCategories({ status: 'loading' });
              setCategoriesAttempt((n) => n + 1);
            }}
            className="mt-2 rounded-xl border border-red-300 px-3 py-1.5 hover:bg-red-100"
          >
            {t('home.tryAgain')}
          </button>
        </div>
      )}

      {categories.status === 'ready' && (
        <div className="mt-6 flex flex-col gap-5">
          <fieldset>
            <legend className="text-sm font-medium text-gray-700">{t('exp.type')}</legend>
            <div className="mt-2 flex gap-2">
              {(
                [
                  ['expense', t('exp.typeExpense')],
                  ['cash_withdrawal', t('exp.typeCash')],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className="cursor-pointer rounded-full border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 has-checked:border-emerald-700 has-checked:bg-emerald-700 has-checked:text-white has-focus-visible:ring-2 has-focus-visible:ring-emerald-500"
                >
                  <input
                    type="radio"
                    name="kind"
                    value={value}
                    checked={kind === value}
                    onChange={() => setKind(value)}
                    className="sr-only"
                  />
                  {label}
                </label>
              ))}
            </div>
            {kind === 'cash_withdrawal' && (
              <p className="mt-2 text-sm text-gray-600">{t('exp.cashNote')}</p>
            )}
          </fieldset>

          <ExpenseForm
            groups={categories.data.groups}
            submitLabel={t('exp.save')}
            clearAfterSave
            quickCategories={quickCategories}
            preferredCategoryId={preferredCategoryId}
            onAttempt={() => setSaved(null)}
            onSave={save}
            onCategoryUnavailable={() => setCategoriesAttempt((n) => n + 1)}
          />

          {saved && (
            <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
              {t('exp.saved', {
                amount: formatMoney(saved.amountMinor),
                category: label(saved.categoryName),
              })}
            </p>
          )}
        </div>
      )}

      <h2 className="mt-6 font-display text-lg font-semibold">{t('exp.recent')}</h2>
      {recent.status === 'loading' && (
        <p className="mt-3 text-sm text-gray-600">{t('exp.loadingRecent')}</p>
      )}
      {recent.status === 'error' && (
        <p className="mt-3 text-sm text-red-700">
          <LoadErrorText message="exp.recentError" />{' '}
          <button
            type="button"
            onClick={() => {
              setRecent({ status: 'loading' });
              setRecentAttempt((n) => n + 1);
            }}
            className="ml-1 inline-flex min-h-10 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            {t('home.tryAgain')}
          </button>
        </p>
      )}
      {recent.status === 'ready' && <RecentExpenses expenses={recent.data.transactions} />}
    </section>
  );
}

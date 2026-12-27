import type {
  CategoriesResponse,
  TransactionResponse,
  TransactionsResponse,
} from '@pennypeak/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { announceDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
import { LoadErrorText } from '../../components/LoadErrorText';
import { showToast } from '../../components/toast';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { ExpenseForm, type ExpenseValues } from './ExpenseForm';
import { recentCategories } from './recentCategories';

const RECENT = '/transactions?limit=10';

/** Asks for what the form needs while the menu is still open, so the form is there at once. */
export function useQuickExpenseReady(): () => void {
  const { authedGet } = useAuth();
  return () => {
    for (const path of ['/categories', RECENT]) authedGet(path).catch(() => undefined);
  };
}

/** The expense form inside the add button: an amount, a recent category, saved. */
export function QuickExpense({ onSaved }: { onSaved: () => void }) {
  const { authedGet, authedSend } = useAuth();
  const { t, category: label } = useT();
  const [groups, setGroups] = useState(
    () => lastAnswer<CategoriesResponse>('/categories')?.groups ?? null,
  );
  const [recent, setRecent] = useState(
    () => lastAnswer<TransactionsResponse>(RECENT)?.transactions ?? null,
  );
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    authedGet<CategoriesResponse>('/categories')
      .then((data) => active && setGroups(data.groups))
      .catch(() => active && setFailed(true));
    authedGet<TransactionsResponse>(RECENT)
      .then((data) => active && setRecent(data.transactions))
      // Without them the form still works: the full list is one tap away.
      .catch(() => active && setRecent([]));
    return () => {
      active = false;
    };
  }, [authedGet, attempt]);

  const quick = useMemo(
    () =>
      recentCategories(
        (recent ?? []).filter((t) => t.kind !== 'estimate' && t.kind !== 'weekly'),
        label,
      ),
    [recent, label],
  );

  async function save(values: ExpenseValues) {
    const saved = await authedSend<TransactionResponse>('POST', '/transactions', values);
    announceDataChanged();
    onSaved();
    showToast({
      text: t('exp.saved', {
        amount: formatMoney(saved.amountMinor),
        category: label(saved.categoryName),
      }),
      undo: async () => {
        await authedSend('DELETE', `/transactions/${saved.id}`);
        announceDataChanged();
      },
    });
  }

  if (failed && !groups) {
    return (
      <p role="alert" className="py-4 text-center text-sm text-red-700">
        <LoadErrorText message="exp.categoriesError" />{' '}
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
          className="min-h-12 px-3 font-semibold underline"
        >
          {t('home.tryAgain')}
        </button>
      </p>
    );
  }
  if (!groups || !recent) {
    return (
      <p role="status" className="py-8 text-center text-sm text-gray-600">
        {t('home.loading')}
      </p>
    );
  }
  return (
    <>
      <ExpenseForm
        compact
        groups={groups}
        submitLabel={t('exp.save')}
        quickCategories={quick}
        onSave={save}
        onCategoryUnavailable={() => setAttempt((n) => n + 1)}
      />
      <Link
        to="/expenses/new?kind=cash"
        className="mt-1 flex min-h-12 items-center justify-center rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-100"
      >
        {t('exp.typeCash')}
      </Link>
    </>
  );
}

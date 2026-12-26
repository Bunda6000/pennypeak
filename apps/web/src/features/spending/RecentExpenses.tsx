import type { TransactionResponse } from '@pennypeak/shared';
import { formatDay } from '../../format';
import { formatMoney } from '../../money';
import { useT } from '../../i18n/translate';

interface RecentExpensesProps {
  expenses: TransactionResponse[];
}

/** The latest expenses, newest first. The full, editable list is a later story. */
export function RecentExpenses({ expenses }: RecentExpensesProps) {
  const { category: label, t } = useT();
  if (expenses.length === 0) {
    return <p className="mt-3 text-sm text-gray-600">{t('exp.none')}</p>;
  }
  return (
    <ul className="mt-3 flex flex-col divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
      {expenses.map((expense) => (
        <li key={expense.id} className="flex items-start justify-between gap-4 p-3">
          <div className="min-w-0">
            <p className="font-medium">
              {expense.kind === 'estimate' ? t('guess.name') : label(expense.categoryName)}
            </p>
            {expense.note && <p className="truncate text-sm text-gray-600">{expense.note}</p>}
            <p className="text-xs text-gray-600">{formatDay(expense.occurredOn)}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-medium">{formatMoney(expense.amountMinor)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

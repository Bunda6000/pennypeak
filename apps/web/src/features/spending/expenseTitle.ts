import { type TransactionResponse, UNSORTED_CATEGORY } from '@pennypeak/shared';
import type { MessageKey } from '../../i18n/messages';

/**
 * What an expense is called in a list: its category, except for amounts the app or a guess put
 * there. A week that the person has given a category is called by that category.
 */
export function expenseTitle(
  expense: Pick<TransactionResponse, 'kind' | 'categoryName'>,
  t: (key: MessageKey) => string,
  category: (name: string) => string,
): string {
  if (expense.kind === 'estimate') return t('guess.name');
  if (expense.kind === 'weekly' && expense.categoryName === UNSORTED_CATEGORY)
    return t('week.name');
  return category(expense.categoryName);
}

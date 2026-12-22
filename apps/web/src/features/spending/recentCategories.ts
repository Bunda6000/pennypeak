import type { TransactionResponse } from '@pennypeak/shared';

/** How many recent categories are one tap away: enough for the usual ones, few enough to scan. */
const MOST = 4;

/** The last few different categories used, newest first. */
export function recentCategories(
  transactions: readonly TransactionResponse[],
  label: (name: string) => string,
): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const item of transactions) {
    if (!seen.has(item.categoryId)) seen.set(item.categoryId, label(item.categoryName));
    if (seen.size === MOST) break;
  }
  return [...seen].map(([id, name]) => ({ id, name }));
}

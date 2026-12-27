import type { CategorySpendingResponse } from '@pennypeak/shared';
import type { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';

/** Worth a word: heading over its limit or, without one, above the usual. */
export const isHigh = (c: CategorySpendingResponse): boolean =>
  c.limitMinor === null ? c.state === 'above' : c.limitState !== 'within';

const excess = (c: CategorySpendingResponse) => c.spentMinor - (c.usualByNowMinor ?? 0);

/** What needs a look first, the biggest difference on top; the rest by amount. */
export function byAttention(
  categories: readonly CategorySpendingResponse[],
): CategorySpendingResponse[] {
  return [...categories].sort((a, b) => {
    if (isHigh(a) !== isHigh(b)) return isHigh(a) ? -1 : 1;
    return isHigh(a) ? excess(b) - excess(a) : b.spentMinor - a.spentMinor;
  });
}

/** One short line under a category; empty when there is nothing to compare with. */
export function stateText(
  c: CategorySpendingResponse,
  t: ReturnType<typeof useT>['t'],
  running: boolean,
): string {
  if (c.limitMinor !== null) {
    const left = c.limitMinor - c.spentMinor;
    return left < 0
      ? t('spend.overLimit', { amount: formatMoney(-left) })
      : t('spend.leftOf', { left: formatMoney(left), limit: formatMoney(c.limitMinor) });
  }
  if (c.state === null) return '';
  if (c.state === 'usual') return t('spend.usual');
  const amount = formatMoney(Math.round(Math.abs(excess(c)) / 100) * 100);
  if (c.state === 'above') return t(running ? 'spend.more' : 'spend.moreMonth', { amount });
  return t(running ? 'spend.less' : 'spend.lessMonth', { amount });
}

/** Most of the everyday money has no category, so comparing categories says little. */
export const mostlyUnsorted = (s: { unsortedMinor: number; everydayMinor: number }): boolean =>
  s.unsortedMinor > 0 && s.unsortedMinor * 2 > s.everydayMinor;

/** What an amount for `days` days is a week. Three figures are enough for an "about". */
export function weekShare(minor: number, days: number): number | null {
  if (minor <= 0 || days < 7) return null;
  const exact = Math.floor((minor / days) * 7);
  const step = 10 ** Math.max(0, String(exact).length - 3);
  return Math.floor(exact / step) * step;
}

import type { CategorySpendingResponse } from '@pennypeak/shared';
import type { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';

const excess = (c: CategorySpendingResponse) => c.spentMinor - (c.usualByNowMinor ?? 0);

/** Whole units: an average with cents only looks exact. */
export const aboveUsual = (c: CategorySpendingResponse): number =>
  Math.round(excess(c) / 100) * 100;

/** The amount of a category; "About" when a part of it comes from a sorted week. */
export function spentText(c: CategorySpendingResponse, t: ReturnType<typeof useT>['t']): string {
  if (!c.about) return formatMoney(c.spentMinor);
  return t('spend.about', { amount: formatMoney(Math.round(c.spentMinor / 100) * 100) });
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
  const amount = formatMoney(Math.abs(aboveUsual(c)));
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

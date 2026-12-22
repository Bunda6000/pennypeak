import type { HealthFactorKey, HealthFactorResponse } from '@pennypeak/shared';
import type { MessageKey } from '../../i18n/messages';
import type { Params } from '../../i18n/translate';
import { formatMoney } from '../../money';

type Translate = (key: MessageKey, params?: Params) => string;

/** What would raise each part of the score. */
export const TIP_KEY = {
  savings_rate: 'hs.tip.savings_rate',
  spending_ratio: 'hs.tip.spending_ratio',
  consistency: 'hs.tip.consistency',
  goal_progress: 'hs.tip.goal_progress',
  emergency_fund: 'hs.tip.emergency_fund',
} as const satisfies Record<HealthFactorKey, MessageKey>;

/** The calculation behind one part, in the person's language and currency. */
export function factorDetail({ key, params: p }: HealthFactorResponse, t: Translate): string {
  switch (key) {
    case 'savings_rate':
      return t('hs.detail.savings_rate', {
        percent: p.percent ?? 0,
        income: formatMoney(p.incomeMinor ?? 0),
        spent: formatMoney(p.spentMinor ?? 0),
        months: p.months ?? 0,
      });
    case 'spending_ratio':
      return t('hs.detail.spending_ratio', { percent: p.percent ?? 0 });
    case 'consistency':
      return t('hs.detail.consistency', { good: p.good ?? 0, months: p.months ?? 0 });
    case 'goal_progress':
      return t('hs.detail.goal_progress', { good: p.good ?? 0, total: p.total ?? 0 });
    case 'emergency_fund':
      return t('hs.detail.emergency_fund', {
        covered: p.covered ?? 0,
        saved: formatMoney(p.savedMinor ?? 0),
        monthly: formatMoney(p.monthlyMinor ?? 0),
      });
  }
}

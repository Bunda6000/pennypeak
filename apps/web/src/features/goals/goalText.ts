import { dateFormat } from '../../i18n/dates';
import type { GoalResponse, GoalStatus } from '@pennypeak/shared';
import { currentLocale } from '../../i18n/language';
import type { MessageKey } from '../../i18n/messages';
import type { Params } from '../../i18n/translate';

export type Translate = (key: MessageKey, params?: Params) => string;

/** "2027-09" → "Sep 2027". */
export function formatMonthYear(month: string): string {
  return dateFormat(currentLocale(), {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
}

export const STATUS_KEY: Record<GoalStatus, MessageKey> = {
  done: 'goals.status.done',
  on_track: 'goals.status.on_track',
  behind: 'goals.status.behind',
  overdue: 'goals.status.overdue',
  no_pace: 'goals.status.no_pace',
  ongoing: 'goals.status.ongoing',
};

export const STATUS_TONE: Record<GoalStatus, string> = {
  done: 'bg-emerald-100 text-emerald-800',
  on_track: 'bg-emerald-100 text-emerald-800',
  behind: 'bg-amber-100 text-amber-800',
  overdue: 'bg-red-100 text-red-800',
  no_pace: 'bg-gray-100 text-gray-700',
  ongoing: 'bg-sky-100 text-sky-800',
};

/** The status label: a goal with no pace and nothing saved is "not started", not just paused. */
export function statusKey(goal: { status: GoalStatus; savedMinor: number }): MessageKey {
  return goal.status === 'no_pace' && goal.savedMinor === 0
    ? 'goals.status.not_started'
    : STATUS_KEY[goal.status];
}

/** The sentence under a goal that says what to do or expect, with the numbers behind it. */
export function goalAdvice(
  goal: GoalResponse,
  money: (mkd: number) => string,
  t: Translate,
): string {
  switch (goal.status) {
    case 'done':
      return t('goals.advice.done');
    case 'ongoing':
      return t('goals.advice.ongoing', { pace: money(goal.paceMinor) });
    case 'overdue':
      return t('goals.advice.overdue', { missing: money(goal.remainingMinor ?? 0) });
    case 'no_pace':
      return goal.requiredMonthlyMinor !== null
        ? t('goals.advice.noPaceRequired', { required: money(goal.requiredMonthlyMinor) })
        : t('goals.advice.noPace');
    case 'behind':
      return t('goals.advice.behind', {
        pace: money(goal.paceMinor),
        when: formatMonthYear(goal.completionMonth!),
        required: money(goal.requiredMonthlyMinor!),
      });
    case 'on_track':
      return goal.completionMonth
        ? t('goals.advice.onTrack', {
            pace: money(goal.paceMinor),
            when: formatMonthYear(goal.completionMonth),
          })
        : '';
  }
}

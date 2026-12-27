import type { CoachCalmResponse } from '@pennypeak/shared';
import { formatDayMonth, localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { GoalMove } from './GoalMove';

/** Nothing is too high: say so, and offer to put what is left over into a goal (ADR-076). */
export function CoachCalmCard({
  calm,
  onNotNow,
}: {
  calm: CoachCalmResponse;
  onNotNow: () => void;
}) {
  const { t } = useT();
  const days = calm.daysInMonth - calm.day;
  return (
    <section
      aria-label={t('coach.note.label')}
      data-testid="coach-calm"
      className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"
    >
      <h2 className="font-display text-xl font-semibold">{t('spend.allUsual')}</h2>
      <p className="mt-1 text-gray-700">
        {t('coach.calm.text', { day: formatDayMonth(localDay()) })}
      </p>
      <p className="mt-1 text-sm text-gray-600">
        {days > 1 && calm.usualRestMinor > 0
          ? t('coach.calm.rest', {
              left: formatMoney(calm.leftMinor),
              days,
              rest: formatMoney(calm.usualRestMinor),
            })
          : t('coach.cat.total', { left: formatMoney(calm.leftMinor) })}
      </p>
      <GoalMove goal={calm.goal} onNotNow={onNotNow} />
    </section>
  );
}

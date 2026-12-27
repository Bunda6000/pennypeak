import type { CoachCategoryResponse, GoalResponse } from '@pennypeak/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { announceDataChanged } from '../../api/dataChanged';
import { formatDayMonth, localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { aboveUsual, spentText, weekShare } from '../spending/categoryState';
import { LimitSum } from '../spending/LimitBox';

interface Props {
  high: CoachCategoryResponse;
  leftMinor: number | null;
  goals: readonly GoalResponse[];
  onNotNow: () => void;
}

const quiet = 'min-h-12 w-full text-sm font-medium text-emerald-700';

/** The category that is too high, and the one thing to do about it (ADR-076). */
export function CoachCategoryCard({ high, leftMinor, goals, onNotNow }: Props) {
  const { authedSend } = useAuth();
  const { t, category: label } = useT();
  const { category, suggestedLimitMinor: suggested } = high;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = label(category.categoryName);
  const today = formatDayMonth(`${high.month}-${String(high.day).padStart(2, '0')}`);
  const days = high.daysInMonth - high.day;
  const limit = category.limitMinor;
  const left = limit === null ? 0 : limit - category.spentMinor;
  const week = limit === null ? null : weekShare(left, days);
  const usual = category.usualByNowMinor;
  const usualMonth = category.usualMonthMinor;

  async function setLimit(limitMinor: number) {
    setBusy(true);
    setFailed(false);
    try {
      await authedSend('PUT', `/spending/${category.categoryId}/limit?today=${localDay()}`, {
        limitMinor,
      });
      announceDataChanged();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  let title: string;
  if (limit === null)
    title = t('coach.cat.above', { name, amount: formatMoney(aboveUsual(category)) });
  else if (left < 0) title = t('coach.cat.over', { name, amount: formatMoney(-left) });
  else if (days > 1) title = t('coach.cat.left', { name, left: formatMoney(left), days });
  else title = t('coach.cat.leftOnly', { name, left: formatMoney(left) });

  return (
    <section
      aria-label={t('coach.note.label')}
      data-testid="coach-category"
      className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"
    >
      <h2 className="font-display text-xl font-semibold text-amber-800">{title}</h2>
      {limit !== null ? (
        <p className="mt-1 text-gray-700">
          {t('spend.ofLimit', { spent: spentText(category, t), limit: formatMoney(limit) })}.{' '}
          {week !== null && t('spend.leftWeek', { week: formatMoney(week) })}
        </p>
      ) : (
        usual !== null &&
        usualMonth !== null && (
          <>
            <p className="mt-1 text-gray-700">
              {t('coach.cat.soFar', {
                spent: spentText(category, t),
                day: today,
                usual: formatMoney(usual),
              })}
            </p>
            {usualMonth > usual && (
              <p className="mt-1 text-sm text-gray-600">
                {t('coach.cat.end', {
                  end: formatMoney(category.spentMinor + usualMonth - usual),
                  usual: formatMoney(usualMonth),
                })}
              </p>
            )}
          </>
        )
      )}

      {limit === null && suggested !== null ? (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void setLimit(suggested)}
            className="mt-4 min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60"
          >
            {t('spend.limitSet', { amount: formatMoney(suggested) })}
          </button>
          <LimitSum category={category} suggested={suggested} month={high.month} goals={goals} />
        </>
      ) : (
        <Link
          to={`/spending/${category.categoryId}`}
          className="mt-4 flex min-h-12 w-full items-center justify-center rounded-xl bg-emerald-700 px-4 font-semibold text-white shadow-sm hover:bg-emerald-800"
        >
          {t('coach.cat.see', { name })}
        </Link>
      )}
      {failed && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {t('spend.limitFailed')}
        </p>
      )}
      <button type="button" onClick={onNotNow} className={`${quiet} mt-1`}>
        {t('coach.notNow')}
      </button>
      {leftMinor !== null && (
        <p className="mt-2 border-t border-gray-100 pt-3 text-sm text-gray-700">
          {leftMinor >= 0
            ? t('coach.cat.total', { left: formatMoney(leftMinor) })
            : t('coach.cat.totalOver', { amount: formatMoney(-leftMinor) })}
        </p>
      )}
    </section>
  );
}

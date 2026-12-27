import type {
  CategoryHistoryResponse,
  CategorySpendingResponse,
  GoalResponse,
} from '@pennypeak/shared';
import { type FormEvent, useState } from 'react';
import { TextField } from '../../components/TextField';
import { formatDayMonth } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { cutEffect } from '../coach/cutEffect';
import { editableAmount, parseMinor } from './amount';
import { weekShare } from './categoryState';
import { shiftMonth } from './months';

const main =
  'mt-3 min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60';
const quiet = 'min-h-12 text-sm font-medium text-emerald-700 disabled:opacity-60';

const monthsFrom = (from: string, to: string) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
  Number(to.slice(5, 7)) -
  Number(from.slice(5, 7)) +
  1;

interface Props {
  data: CategoryHistoryResponse;
  goals: readonly GoalResponse[];
  /** Saves the limit; null takes it away. */
  onSave: (limitMinor: number | null) => Promise<void>;
}

/** What a suggested limit would keep, and what that does for a goal. */
export function LimitSum({
  category,
  suggested,
  month,
  goals,
}: {
  category: CategorySpendingResponse;
  suggested: number;
  month: string;
  goals: readonly GoalResponse[];
}) {
  const { t } = useT();
  const kept = (category.usualMonthMinor ?? 0) - suggested;
  const goal = kept > 0 ? cutEffect(kept, goals, month).goal : null;
  const before = goal?.before ? monthsFrom(month, goal.before) : null;
  const after = goal?.after ? monthsFrom(month, goal.after) : null;
  const nextMonth = formatDayMonth(`${shiftMonth(month, 1)}-01`);
  return (
    <p className="mt-1 text-sm text-gray-600">
      {category.spentMinor > suggested && `${t('spend.limitNext', { day: nextMonth })} `}
      {t('spend.limitWhy', { month: formatMoney(kept), year: formatMoney(kept * 12) })}{' '}
      {goal &&
        before !== null &&
        after !== null &&
        after < before &&
        t('spend.limitGoal', { goal: goal.name, after, before })}
    </p>
  );
}

/** Offers a limit with its sum, or shows how much of it is left. */
export function LimitBox({ data, goals, onSave }: Props) {
  const { t } = useT();
  const { category, suggestedLimitMinor: suggested } = data;
  const limit = category.limitMinor;
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(value: number | null) {
    setBusy(true);
    setError(null);
    try {
      await onSave(value);
      setTyping(false);
    } catch {
      setError(t('spend.limitFailed'));
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseMinor(text);
    if (value === null || value <= 0) setError(t('spend.limitBad'));
    else void save(value);
  }
  function open() {
    setText(editableAmount(limit ?? suggested ?? category.usualMonthMinor ?? 0).replace(/^0$/, ''));
    setError(null);
    setTyping(true);
  }

  const left = limit !== null ? limit - category.spentMinor : 0;
  const days = data.daysInMonth - data.day;
  const week = weekShare(left, days);

  return (
    <section
      aria-labelledby="limit-title"
      className="mt-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
    >
      {limit !== null ? (
        <>
          <h2 id="limit-title" className="font-display text-lg font-semibold">
            {t('spend.ofLimit', {
              spent: formatMoney(category.spentMinor),
              limit: formatMoney(limit),
            })}
          </h2>
          <div aria-hidden="true" className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100">
            <div
              className={`h-full rounded-full ${category.limitState === 'within' ? 'bg-gray-400' : 'bg-amber-600'}`}
              style={{ width: `${Math.min(100, (category.spentMinor / limit) * 100)}%` }}
            />
          </div>
          <p className="mt-2 text-sm text-gray-700">
            {left < 0
              ? t('spend.overLimit', { amount: formatMoney(-left) })
              : days > 1
                ? t('spend.leftDays', { left: formatMoney(left), days })
                : t('spend.leftOnly', { left: formatMoney(left) })}{' '}
            {week !== null && t('spend.leftWeek', { week: formatMoney(week) })}
          </p>
        </>
      ) : (
        <>
          <h2 id="limit-title" className="font-semibold">
            {suggested !== null
              ? t('spend.limitAsk', { amount: formatMoney(suggested) })
              : t('spend.limitAny')}
          </h2>
          {suggested !== null && (
            <LimitSum category={category} suggested={suggested} month={data.month} goals={goals} />
          )}
        </>
      )}

      {typing ? (
        <form onSubmit={submit} noValidate className="mt-3">
          <TextField
            label={t('spend.limitField')}
            inputMode="decimal"
            value={text}
            onChange={(event) => setText(event.target.value)}
            error={error ?? undefined}
          />
          <button type="submit" disabled={busy} className={main}>
            {t('spend.limitSave')}
          </button>
          <button type="button" onClick={() => setTyping(false)} className={`${quiet} w-full`}>
            {t('common.cancel')}
          </button>
        </form>
      ) : (
        <>
          {limit !== null ? (
            <div className="mt-1 flex gap-6">
              <button type="button" disabled={busy} onClick={open} className={quiet}>
                {t('spend.limitChange')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save(null)}
                className={quiet}
              >
                {t('spend.limitRemove')}
              </button>
            </div>
          ) : suggested !== null ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save(suggested)}
                className={main}
              >
                {t('spend.limitSet', { amount: formatMoney(suggested) })}
              </button>
              <button type="button" onClick={open} className={`${quiet} mt-1 w-full`}>
                {t('spend.limitOther')}
              </button>
            </>
          ) : (
            <button type="button" onClick={open} className={quiet}>
              {t('spend.limitSetAny')}
            </button>
          )}
          {error && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}

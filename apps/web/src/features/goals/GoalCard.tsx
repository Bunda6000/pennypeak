import type { GoalResponse } from '@pennypeak/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { CoinStack } from '../../components/CoinStack';
import { CoinShower, SHOWER_MS } from '../../components/CoinShower';
import { Expand } from '../../motion/Expand';
import { parseMinor } from '../spending/amount';
import { goalAdvice, formatMonthYear, statusKey, STATUS_TONE } from './goalText';

interface Props {
  goal: GoalResponse;
  busy: boolean;
  /** Open shows what can be done with the goal. */
  open: boolean;
  onToggle: (open: boolean) => void;
  onContribute: (goalId: string, amountMinor: number, day: string) => Promise<boolean>;
  onArchive: (goalId: string, archived: boolean) => void;
}

/** One goal: progress and the sentence that explains it. A tap opens the form to move money. */
export function GoalCard({ goal, busy, open, onToggle, onContribute, onArchive }: Props) {
  const { t } = useT();
  const money = (mkd: number) => formatMoney(mkd);
  const [amount, setAmount] = useState('');
  const [pulse, setPulse] = useState(false);
  // The shower plays once, when a saved amount takes the goal from not reached to reached.
  const done = goal.status === 'done';
  const [wasDone, setWasDone] = useState(done);
  const [showering, setShowering] = useState(false);
  if (done !== wasDone) {
    setWasDone(done);
    setShowering(done);
  }
  useEffect(() => {
    if (!showering) return;
    const timer = setTimeout(() => setShowering(false), SHOWER_MS);
    return () => clearTimeout(timer);
  }, [showering]);
  const percent = goal.progress === null ? null : Math.round(goal.progress * 100);

  async function submit(event: FormEvent, sign: 1 | -1) {
    event.preventDefault();
    const value = parseMinor(amount);
    if (value === null || value <= 0) return;
    if (await onContribute(goal.id, sign * value, localDay())) {
      setAmount('');
      setPulse(sign === 1);
    }
  }

  return (
    <li
      data-open={open}
      className={`relative overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm p-4 ${goal.archived ? 'bg-gray-50' : ''}`}
    >
      {showering && <CoinShower />}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(!open)}
        className="block w-full rounded-xl text-left"
      >
        <span className="flex items-end gap-4">
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-display mr-auto text-base font-semibold">{goal.name}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_TONE[goal.status]}`}>
                {t(statusKey(goal))}
              </span>
            </span>
            <span className="mt-2 block text-sm text-gray-700">
              {goal.targetMinor !== null
                ? t('goals.savedOf', {
                    saved: money(goal.savedMinor),
                    target: money(goal.targetMinor),
                  })
                : money(goal.savedMinor)}
              {goal.targetMonth && t('goals.by', { month: formatMonthYear(goal.targetMonth) })}
            </span>
            {percent !== null && (
              <span
                role="progressbar"
                aria-label={t('goals.progress', { name: goal.name })}
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-2 block h-2 overflow-hidden rounded-full bg-gray-100"
              >
                <span
                  className="pp-bar block h-full bg-emerald-600"
                  style={{ width: `${percent}%` }}
                />
              </span>
            )}
            <span className="mt-2 block text-sm text-gray-600">{goalAdvice(goal, money, t)}</span>
          </span>
          {percent !== null && goal.progress !== null && (
            <CoinStack
              progress={goal.progress}
              label={t('goals.coins', { percent, name: goal.name })}
            />
          )}
        </span>
      </button>

      {!open && !goal.archived && !done && (
        <button
          type="button"
          onClick={() => onToggle(true)}
          className="mt-3 min-h-12 w-full rounded-xl border border-emerald-700 px-4 text-sm font-semibold text-emerald-700"
        >
          {t('goals.addMoney')}
        </button>
      )}

      <Expand open={open}>
        {goal.achievability !== null && goal.status !== 'done' && (
          <p className="mt-2 text-xs text-gray-600">
            {t('goals.chance', { percent: goal.achievability })}
          </p>
        )}
        {!goal.archived && (
          <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => submit(e, 1)}>
            <input
              inputMode="decimal"
              placeholder={t('goals.amountPlaceholder')}
              aria-label={t('goals.amountFor', { name: goal.name })}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="min-h-12 min-w-0 flex-1 basis-32 rounded-[14px] border border-gray-300 bg-white px-3"
            />
            <button
              type="submit"
              disabled={busy}
              aria-label={t('goals.addTo', { name: goal.name })}
              onAnimationEnd={() => setPulse(false)}
              className={`min-h-12 rounded-xl bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-60 ${pulse ? 'pp-pulse' : ''}`}
            >
              {t('goals.add')}
            </button>
            <button
              type="button"
              disabled={busy}
              aria-label={t('goals.takeOutOf', { name: goal.name })}
              onClick={(e) => void submit(e, -1)}
              className="rounded-xl border border-gray-300 bg-white px-4 text-sm hover:bg-gray-50 disabled:opacity-60"
            >
              {t('goals.takeOut')}
            </button>
          </form>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => onArchive(goal.id, !goal.archived)}
          aria-label={t(goal.archived ? 'goals.restoreName' : 'goals.archiveName', {
            name: goal.name,
          })}
          className="mt-2 min-h-12 rounded-xl px-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
        >
          {t(goal.archived ? 'goals.restore' : 'goals.archive')}
        </button>
      </Expand>
    </li>
  );
}

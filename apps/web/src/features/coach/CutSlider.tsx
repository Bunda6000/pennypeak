import type { GoalResponse } from '@pennypeak/shared';
import { useId, useState } from 'react';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { formatMonthYear } from '../goals/goalText';
import { currentMonth } from '../spending/months';
import { type CutEffect, cutEffect } from './cutEffect';

interface CutSliderProps {
  /** The category's name. */
  name: string;
  startMinor: number;
  /** What the category usually costs a month: the most that can be cut. */
  usualMinor: number;
  goals: readonly GoalResponse[];
}

/** "What if I spent less on this?" Drag and read the result; nothing is saved or sent. */
export function CutSlider({ name, startMinor, usualMinor, goals }: CutSliderProps) {
  const { t } = useT();
  const id = useId();
  const max = Math.max(100, Math.ceil(usualMinor / 100) * 100);
  // About fifty stops over the whole width, in whole units of money.
  const step = Math.max(100, Math.round(max / 50 / 100) * 100);
  const [cut, setCut] = useState(startMinor);
  const effect = cutEffect(cut, goals, currentMonth());
  const goal = effect.goal;

  return (
    <div className="mt-3 border-t border-gray-200 pt-3">
      <label htmlFor={id} className="block">
        {t('coach.cut.label', { name })} <strong>{formatMoney(cut)}</strong>
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={max}
        step={step}
        value={cut}
        aria-valuetext={formatMoney(cut)}
        onChange={(event) => setCut(Number(event.target.value))}
        className="h-12 w-full accent-emerald-700"
      />
      <dl className="grid grid-cols-2 gap-3">
        <div className="flex flex-col-reverse">
          <dt className="text-gray-600">{t('coach.cut.year')}</dt>
          <dd className="font-display text-xl font-bold">{formatMoney(effect.yearlyMinor)}</dd>
        </div>
        {goal && (
          <div className="flex flex-col-reverse">
            <dt className="text-gray-600">{t('coach.cut.goal', { goal: goal.name })}</dt>
            <dd className="font-display text-xl font-bold">
              {goal.after ? formatMonthYear(goal.after) : '–'}
            </dd>
          </div>
        )}
      </dl>
      {goal && <GoalLines goal={goal} cutMinor={cut} />}
      {goal?.before && goal.before !== goal.after && (
        <p className="mt-1 text-gray-600">
          {t('coach.cut.before', { month: formatMonthYear(goal.before) })}
        </p>
      )}
    </div>
  );
}

const WIDTH = 320;
const TOP = 10;
const BOTTOM = 84;

/** The goal filling up: as it is now, and with the money saved added. */
function GoalLines({ goal, cutMinor }: { goal: NonNullable<CutEffect['goal']>; cutMinor: number }) {
  const line = (paceMinor: number) =>
    Array.from({ length: goal.months + 1 }, (_, i) => {
      const share = Math.min(1, (goal.savedMinor + paceMinor * i) / goal.targetMinor);
      return `${((i / goal.months) * WIDTH).toFixed(1)},${(BOTTOM - share * (BOTTOM - TOP)).toFixed(1)}`;
    }).join(' ');
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${BOTTOM + 4}`}
      aria-hidden="true"
      className="pp-wipe-left mt-3 w-full"
      fill="none"
    >
      <path
        d={`M0 ${TOP}H${WIDTH}`}
        style={{ stroke: 'var(--color-gray-400)' }}
        strokeDasharray="4 4"
      />
      <polyline
        points={line(goal.paceMinor)}
        style={{ stroke: 'var(--color-gray-500)' }}
        strokeWidth="2"
      />
      <polyline
        points={line(goal.paceMinor + cutMinor)}
        style={{ stroke: 'var(--color-emerald-500)' }}
        strokeWidth="3.5"
      />
    </svg>
  );
}

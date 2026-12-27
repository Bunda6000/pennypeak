import type { CoachNoteResponse } from '@pennypeak/shared';
import { useState } from 'react';
import { useT } from '../../i18n/translate';
import { formatMoney as money } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { formatMonth } from '../spending/months';
import { goalWords } from './noteText';

interface Props {
  goal: CoachNoteResponse['goal'];
  onNotNow: () => void;
}

/** What the money left over does for a goal, and one tap to put it there. */
export function GoalMove({ goal, onNotNow }: Props) {
  const { authedSend } = useAuth();
  const { t } = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const goalText = goal ? goalWords(goal, t, money) : null;

  async function putAside() {
    if (!goal || state === 'busy') return;
    setState('busy');
    try {
      await authedSend('POST', `/goals/${goal.goalId}/contributions`, {
        amountMinor: goal.amountMinor,
        // UTC, as the server checks the date against its own: local midnight must not look like tomorrow.
        occurredOn: new Date().toISOString().slice(0, 10),
      });
      setState('done');
    } catch {
      setState('failed');
    }
  }

  return (
    <>
      {goal && goalText && (
        <div className="mt-4 border-t border-gray-100 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-600">
            {t('coach.note.do')}
          </p>
          <p className="mt-1 font-medium">{goalText.line}</p>
          <div
            role="progressbar"
            aria-label={goal.name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((goal.savedMinor / Math.max(goal.targetMinor, 1)) * 100)}
            className="mt-2 h-2 rounded-full bg-gray-200"
          >
            <div
              className="h-2 rounded-full bg-emerald-700"
              style={{
                width: `${Math.min(100, (goal.savedMinor / Math.max(goal.targetMinor, 1)) * 100)}%`,
              }}
            />
          </div>
          <p className="mt-1 text-sm text-gray-600">
            {t('coach.note.goalSaved', {
              saved: money(goal.savedMinor),
              target: money(goal.targetMinor),
            })}
            {goal.completionBefore && goal.completionAfter && (
              <>
                {' · '}
                {t('coach.note.finish')} <s>{formatMonth(goal.completionBefore)}</s> →{' '}
                <strong>{formatMonth(goal.completionAfter)}</strong>
              </>
            )}
          </p>
          <p className="mt-2 rounded bg-gray-50 px-2 py-1 text-sm text-gray-600">{goalText.calc}</p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {goal && state !== 'done' && (
          <button
            type="button"
            disabled={state === 'busy'}
            onClick={() => void putAside()}
            className="min-h-11 rounded-xl bg-emerald-800 px-4 font-medium text-white disabled:opacity-60"
          >
            {t('coach.note.putAside', { amount: money(goal.amountMinor) })}
          </button>
        )}
        {state !== 'done' && (
          <button
            type="button"
            onClick={onNotNow}
            className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            {t('coach.notNow')}
          </button>
        )}
      </div>
      <p
        role={state === 'failed' ? 'alert' : 'status'}
        className={`mt-2 text-sm ${state === 'failed' ? 'text-red-700' : 'text-emerald-800'}`}
      >
        {state === 'done' && goal
          ? t('coach.note.done', { amount: money(goal.amountMinor), goal: goal.name })
          : state === 'failed'
            ? t('coach.note.failed')
            : ''}
      </p>
    </>
  );
}

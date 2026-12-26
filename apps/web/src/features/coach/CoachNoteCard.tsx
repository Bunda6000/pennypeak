import { dateFormat } from '../../i18n/dates';
import type { CoachNoteResponse } from '@pennypeak/shared';
import { useState } from 'react';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { formatMonth } from '../spending/months';
import { useAuth } from '../auth/AuthContext';
import { goalWords, noteWords } from './noteText';

const GREETING = {
  morning: 'home.greet.morning',
  afternoon: 'home.greet.afternoon',
  evening: 'home.greet.evening',
} as const;

function greeting(now = new Date()) {
  const hour = now.getHours();
  return hour < 12 ? GREETING.morning : hour < 18 ? GREETING.afternoon : GREETING.evening;
}

interface CoachNoteCardProps {
  note: CoachNoteResponse;
  name: string;
  onNotNow: () => void;
}

/** The proactive coach note at the top of the Coach page: where spending stands, and what to do with the leftover. */
export function CoachNoteCard({ note, name, onNotNow }: CoachNoteCardProps) {
  const { authedSend } = useAuth();
  const { t, language } = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const money = (minor: number) => formatMoney(minor);
  const words = noteWords(note, t, money, formatMonth(note.month));
  const goal = note.goal;
  const goalText = goal ? goalWords(goal, t, money) : null;
  const dateText = dateFormat(language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());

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
    <section
      aria-label={t('coach.note.label')}
      data-testid="coach-note"
      className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-gray-600">
          <span className="font-medium text-gray-900">{t(greeting(), { name })}</span> · {dateText}
        </p>
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
          {t('coach.note.new')}
        </span>
      </div>

      <h2 className="mt-3 font-display text-xl font-semibold">{words.headline}</h2>
      <p className="mt-1 text-gray-700">{words.text}</p>
      <p className="mt-2 rounded bg-gray-50 px-2 py-1 text-sm text-gray-600">
        {words.calcExpected}
        <br />
        {words.calcProjected}
      </p>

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
      <p className="mt-1 text-xs text-gray-600">
        {t('coach.note.footnote', { days: note.daysElapsed })}
      </p>
    </section>
  );
}

import type { GoalsResponse, IncomesResponse, TransactionsResponse } from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useDataChanged } from '../../api/dataChanged';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';

/** On this device: "hidden" when the person closed the card, "done" once every step was done. */
export const START_KEY = 'pennypeak.start';

type Step = 'income' | 'expense' | 'goal';

const STEPS: { id: Step; to: string; label: MessageKey }[] = [
  { id: 'income', to: '/income', label: 'start.income' },
  { id: 'expense', to: '/expenses/new', label: 'start.expense' },
  { id: 'goal', to: '/goals', label: 'start.goal' },
];

function saved(): string | null {
  try {
    return window.localStorage.getItem(START_KEY);
  } catch {
    return null;
  }
}

function save(value: 'hidden' | 'done') {
  try {
    window.localStorage.setItem(START_KEY, value);
  } catch {
    // Not remembered: the card checks again next time, nothing else changes.
  }
}

/**
 * The first steps for a new person, each ticked off once it is done. It stays until every step is
 * done or the person hides it, so later steps are not lost after the first entry.
 */
export function GetStartedCard() {
  const { t } = useT();
  const { authedGet } = useAuth();
  const [closed, setClosed] = useState(() => saved() !== null);
  const [done, setDone] = useState<Record<Step, boolean> | null>(null);

  const [version, setVersion] = useState(0);
  useDataChanged(useCallback(() => setVersion((n) => n + 1), []));

  useEffect(() => {
    if (closed) return;
    let active = true;
    Promise.all([
      authedGet<IncomesResponse>('/income'),
      authedGet<TransactionsResponse>('/transactions?limit=1'),
      authedGet<GoalsResponse>('/goals'),
    ])
      .then(([income, transactions, goals]) => {
        if (!active) return;
        const next = {
          income: income.incomes.length > 0,
          expense: transactions.transactions.length > 0,
          goal: goals.goals.length > 0,
        };
        if (Object.values(next).every(Boolean)) {
          save('done');
          setClosed(true);
        } else {
          setDone(next);
        }
      })
      // The card is a helper: when it cannot tell what is done it simply stays away.
      .catch(() => active && setDone(null));
    return () => {
      active = false;
    };
  }, [authedGet, closed, version]);

  if (closed || !done) return null;
  const count = STEPS.filter((step) => done[step.id]).length;

  return (
    <section
      aria-labelledby="start-title"
      className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="start-title" className="font-display text-lg font-semibold text-emerald-900">
            {t('start.title')}
          </h2>
          <p className="mt-1 text-sm text-emerald-900">
            {count === 0
              ? t('start.intro')
              : t('start.progress', { done: count, total: STEPS.length })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            save('hidden');
            setClosed(true);
          }}
          className="min-h-11 shrink-0 rounded-xl px-2 text-sm font-medium text-emerald-800 underline"
        >
          {t('start.hide')}
        </button>
      </div>
      <ol className="mt-3 flex flex-col gap-2">
        {STEPS.map((step, index) => {
          const finished = done[step.id];
          const mark = (
            <span
              aria-hidden="true"
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${
                finished
                  ? 'bg-emerald-700 text-white'
                  : 'border-2 border-emerald-700 text-emerald-800'
              }`}
            >
              {finished ? '✓' : index + 1}
            </span>
          );
          return (
            <li key={step.id}>
              {finished ? (
                <p className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm text-gray-600 line-through">
                  {mark}
                  <span>
                    {t(step.label)}
                    <span className="sr-only"> {t('start.stepDone')}</span>
                  </span>
                </p>
              ) : (
                <Link
                  to={step.to}
                  className="flex min-h-11 items-center gap-3 rounded-xl bg-white px-3 text-sm font-medium text-gray-800 shadow-sm"
                >
                  {mark}
                  {t(step.label)}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

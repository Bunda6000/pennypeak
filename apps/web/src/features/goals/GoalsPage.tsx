import type { CreateGoalData, GoalsResponse } from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { errorKey } from '../../api/errorMessage';
import { useEffect, useState } from 'react';
import { ApiError } from '../../api/client';
import { lastAnswer } from '../../api/lastAnswer';
import { PageHeader } from '../../components/PageHeader';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { formatMoney } from '../../money';
import { GoalCard } from './GoalCard';
import { NewGoalForm } from './NewGoalForm';

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: GoalsResponse };

/** Phase 2: savings goals with progress and the monthly amount needed. */
export function GoalsPage() {
  const { authedGet, authedSend } = useAuth();
  const { t } = useT();
  const [load, setLoad] = useState<Load>(() => {
    const data = lastAnswer<GoalsResponse>('/goals');
    return data ? { status: 'ready', data } : { status: 'loading' };
  });
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    authedGet<GoalsResponse>(showArchived ? '/goals?includeArchived=true' : '/goals')
      .then((data) => active && setLoad({ status: 'ready', data }))
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, attempt, showArchived]);

  async function run(change: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setProblem(null);
    try {
      await change();
      setAttempt((n) => n + 1);
      return true;
    } catch (error) {
      setProblem(
        error instanceof ApiError
          ? errorKey(error)
            ? t(errorKey(error)!)
            : (Object.values(error.details)[0] ?? error.message)
          : t('goals.problem'),
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  const goals = load.status === 'ready' ? load.data.goals : [];
  const active = goals.filter((g) => !g.archived);
  const pace = active.filter((g) => g.status !== 'done').reduce((sum, g) => sum + g.paceMinor, 0);

  return (
    <section className="mx-auto max-w-md md:max-w-3xl p-4">
      <PageHeader backTo="/" backLabel={t('goals.home')} title={t('goals.title')} />
      {active.length > 0 && (
        <p data-testid="goals-summary" className="text-sm text-gray-600">
          {t(active.length === 1 ? 'goals.summaryOne' : 'goals.summary', {
            saved: formatMoney(active.reduce((sum, g) => sum + g.savedMinor, 0)),
            count: active.length,
          })}
          {pace > 0 && t('goals.summaryPace', { pace: formatMoney(pace) })}
        </p>
      )}

      {load.status === 'loading' && (
        <p role="status" className="mt-4 text-gray-600">
          {t('goals.loading')}
        </p>
      )}
      {load.status === 'error' && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          <LoadErrorText message="goals.loadError" />{' '}
          <button
            type="button"
            className="ml-1 inline-flex min-h-10 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('home.tryAgain')}
          </button>
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {problem}
        </p>
      )}

      {load.status === 'ready' && (
        <>
          {goals.length === 0 && !adding && (
            <p className="mt-4 text-gray-600">{t('goals.empty')}</p>
          )}
          <ul className="pp-stage mt-4 flex flex-col gap-3">
            {goals.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                busy={busy}
                open={openId === goal.id}
                onToggle={(open) => setOpenId(open ? goal.id : null)}
                onContribute={(id, amountMinor, occurredOn) =>
                  run(() =>
                    authedSend('POST', `/goals/${id}/contributions`, { amountMinor, occurredOn }),
                  )
                }
                onArchive={(id, archived) =>
                  void run(() => authedSend('PATCH', `/goals/${id}`, { archived }))
                }
              />
            ))}
          </ul>

          {adding ? (
            <NewGoalForm
              busy={busy}
              onCancel={() => setAdding(false)}
              onCreate={async (data: CreateGoalData) => {
                const ok = await run(() => authedSend('POST', '/goals', data));
                if (ok) setAdding(false);
                return ok;
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="pp-raised mt-4 inline-flex min-h-12 items-center rounded-2xl px-5 text-sm font-semibold"
            >
              {t('goals.new')}
            </button>
          )}

          <label className="mt-4 flex min-h-12 items-center gap-3 text-sm text-gray-700">
            <input
              type="checkbox"
              className="size-5"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            {t('goals.showArchived')}
          </label>
        </>
      )}
    </section>
  );
}

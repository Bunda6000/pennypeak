import type {
  GoalsResponse,
  IdeaLevel,
  SavingsIdeaResponse,
  SavingsIdeasResponse,
} from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { useEffect, useState } from 'react';
import { lastAnswer } from '../../api/lastAnswer';
import { UndoToast } from '../../components/useUndoable';
import { Link, useLocation } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useT } from '../../i18n/translate';
import { ideaText } from './ideaText';
import { useAuth } from '../auth/AuthContext';
import { ForecastSection } from '../forecast/ForecastSection';
import { HealthScoreCard } from '../home/HealthScoreCard';
import { currentMonth } from '../spending/months';
import { CoachCalmCard } from './CoachCalmCard';
import { CoachCategoryCard } from './CoachCategoryCard';
import { CoachNoteCard } from './CoachNoteCard';
import { CoachWaitingCard } from './CoachWaitingCard';
import { CoachQuestions } from './CoachQuestions';
import { IdeaCard } from './IdeaCard';
import { readDismissed, saveDismissed } from './dismissed';
import { useCoachNote } from './useCoachNote';

type Load =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: SavingsIdeasResponse };

function TuneLink({ level }: { level: IdeaLevel }) {
  const { t } = useT();
  return (
    <Link
      to="/settings#coach-ideas"
      className="inline-flex min-h-12 items-center text-sm font-medium text-emerald-700 hover:underline"
    >
      {t('coach.tune', { level: t(`coach.level.${level}`) })}
    </Link>
  );
}

/** The coach in one place: today's note, ideas to try, questions, and where things are going. */
export function CoachPage() {
  const { authedGet, authedSend, state, mode } = useAuth();
  const { t, language, category } = useT();
  const { note, waiting, category: high, calm, leftMinor, hidden, hide } = useCoachNote();
  // On a device there is no account, only a made-up address nobody should see.
  const name =
    state.status === 'authenticated'
      ? (state.user.displayName ?? (mode === 'device' ? t('home.deviceName') : state.user.email))
      : '';
  const { hash } = useLocation();
  const [attempt, setAttempt] = useState(0);
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed());
  const path = `/insights/ideas?month=${currentMonth()}`;
  const [load, setLoad] = useState<Load>(() => {
    const data = lastAnswer<SavingsIdeasResponse>(path);
    return data ? { status: 'ready', data } : { status: 'loading' };
  });
  const [goals, setGoals] = useState(() => lastAnswer<GoalsResponse>('/goals')?.goals ?? []);
  const [openId, setOpenId] = useState<string | null>(null);
  // "Not now" is kept on the server, so it follows the person to every device. This device's own
  // list is merged in once, so nothing put aside before the sync is lost.
  useEffect(() => {
    let active = true;
    authedGet<{ ids: string[] }>('/coach/dismissed-ideas')
      .then(({ ids }) => {
        if (!active) return;
        const local = readDismissed();
        const missing = local.filter((id) => !ids.includes(id));
        if (missing.length > 0) {
          authedSend<null>('PUT', '/coach/dismissed-ideas', { ids: missing.slice(-200) }).catch(
            () => undefined,
          );
        }
        setDismissed((current) => {
          const merged = [...new Set([...ids, ...local, ...current])];
          saveDismissed(merged);
          return merged;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authedGet, authedSend]);

  useEffect(() => {
    let active = true;
    authedGet<SavingsIdeasResponse>(path)
      .then((data) => active && setLoad({ status: 'ready', data }))
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, path, attempt]);

  // The goals say what a saving would do; without them the ideas still work.
  useEffect(() => {
    let active = true;
    authedGet<GoalsResponse>('/goals')
      .then((data) => active && setGoals(data.goals))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authedGet]);

  // Links to the old Forecast screen open here, at the forecast.
  useEffect(() => {
    if (hash === '#forecast') document.getElementById('forecast')?.scrollIntoView?.();
  }, [hash]);

  const ideas = load.status === 'ready' ? load.data.ideas : [];
  // The category in the card on top is not repeated as an idea with other numbers.
  const visible = ideas.filter(
    (idea) => !dismissed.includes(idea.id) && idea.categoryId !== high?.category.categoryId,
  );
  // The one worth most a month comes first; ideas that only inform come last, as sent.
  const best = visible.find((idea) => idea.monthlyImpactMinor > 0);
  const ordered = best ? [best, ...visible.filter((idea) => idea !== best)] : visible;

  /** The idea just put aside, so one tap can bring it back. */
  const [lastDismissed, setLastDismissed] = useState<SavingsIdeaResponse | null>(null);
  useEffect(() => {
    if (!lastDismissed) return;
    const timer = setTimeout(() => setLastDismissed(null), 6000);
    return () => clearTimeout(timer);
  }, [lastDismissed]);
  const dismiss = (idea: SavingsIdeaResponse) => {
    const next = [...dismissed, idea.id];
    setDismissed(next);
    saveDismissed(next);
    setLastDismissed(idea);
    setOpenId(null);
    authedSend<null>('PUT', '/coach/dismissed-ideas', { ids: [idea.id] }).catch(() => undefined);
  };
  const bringBack = () => {
    if (!lastDismissed) return;
    const next = dismissed.filter((id) => id !== lastDismissed.id);
    setDismissed(next);
    saveDismissed(next);
    authedSend<null>('DELETE', '/coach/dismissed-ideas', { ids: [lastDismissed.id] }).catch(
      () => undefined,
    );
    setLastDismissed(null);
  };

  return (
    <section className="mx-auto max-w-md md:max-w-3xl p-4">
      <PageHeader backTo="/" backLabel={t('goals.home')} title={t('coach.title')} />
      <p className="text-sm text-gray-600">{t('coach.subtitle')}</p>

      {load.status === 'loading' && (
        <p role="status" className="mt-4 text-gray-600">
          {t('home.loading')}
        </p>
      )}
      {load.status === 'error' && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          <LoadErrorText message="coach.loadError" />{' '}
          <button
            type="button"
            className="ml-1 inline-flex min-h-12 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('home.tryAgain')}
          </button>
        </p>
      )}

      {high && !hidden && (
        <CoachCategoryCard high={high} leftMinor={leftMinor} goals={goals} onNotNow={hide} />
      )}
      {calm && !hidden && <CoachCalmCard calm={calm} onNotNow={hide} />}
      {note && !hidden && <CoachNoteCard note={note} name={name} onNotNow={hide} />}
      {waiting && <CoachWaitingCard waiting={waiting} />}

      {load.status === 'ready' && (
        <>
          {visible.length === 0 && (
            <div className="mt-4 rounded-2xl border border-gray-200 bg-white shadow-sm p-4 text-gray-700">
              <p>{ideas.length === 0 ? t('forecast.ideas.empty') : t('coach.noneLeft')}</p>
              <TuneLink level={load.data.level} />
            </div>
          )}

          {ordered.length > 0 && (
            <div className="mt-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base font-semibold">
                  {t('forecast.ideas.title')}
                </h2>
                <TuneLink level={load.data.level} />
              </div>
              <ul className="pp-stage mt-1 flex flex-col gap-3">
                {ordered.map((idea) => (
                  <IdeaCard
                    key={idea.id}
                    idea={idea}
                    first={idea === best}
                    open={openId === idea.id}
                    onToggle={(open) => setOpenId(open ? idea.id : null)}
                    goals={goals}
                    onNotNow={() => dismiss(idea)}
                  />
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <HealthScoreCard />
      <ForecastSection />
      <CoachQuestions ideas={ordered} goals={goals} />
      <p className="mt-6 text-xs text-gray-600">{t('coach.disclaimer')}</p>
      {lastDismissed && (
        <UndoToast
          message={t('coach.putAside', {
            title: ideaText(lastDismissed, { t, language, category }).title,
          })}
          onUndo={bringBack}
        />
      )}
    </section>
  );
}

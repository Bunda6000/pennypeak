import type { IdeaLevel, SavingsIdeaResponse, SavingsIdeasResponse } from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { useEffect, useState } from 'react';
import { swipeIcons, SwipeRow } from '../../components/SwipeRow';
import { UndoToast } from '../../components/useUndoable';
import { Link, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useT } from '../../i18n/translate';
import { ideaText } from './ideaText';
import { useAuth } from '../auth/AuthContext';
import { AskCoach } from '../forecast/AskCoach';
import { formatMoney } from '../../money';
import { currentMonth } from '../spending/months';
import { CoachNoteCard } from './CoachNoteCard';
import { readDismissed, saveDismissed } from './dismissed';
import { useCoachNote } from './useCoachNote';

type Load =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: SavingsIdeasResponse };

/** Phase 4/5: the coach in one place: the biggest opportunity, more ideas, and a box to ask. */
function TuneLink({ level }: { level: IdeaLevel }) {
  const { t } = useT();
  return (
    <Link
      to="/settings#coach-ideas"
      className="inline-flex min-h-10 items-center text-sm font-medium text-emerald-700 hover:underline"
    >
      {t('coach.tune', { level: t(`coach.level.${level}`) })}
    </Link>
  );
}

export function CoachPage() {
  const { authedGet, authedSend, state, mode } = useAuth();
  const { t, language, category } = useT();
  const words = (idea: SavingsIdeaResponse) => ideaText(idea, { t, language, category });
  const { note, hidden, hide } = useCoachNote();
  // On a device there is no account, only a made-up address nobody should see.
  const name =
    state.status === 'authenticated'
      ? (state.user.displayName ?? (mode === 'device' ? t('home.deviceName') : state.user.email))
      : '';
  const navigate = useNavigate();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed());
  const month = currentMonth();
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
  const money = (mkd: number) => formatMoney(mkd);

  useEffect(() => {
    let active = true;
    authedGet<SavingsIdeasResponse>(`/insights/ideas?month=${month}`)
      .then((data) => active && setLoad({ status: 'ready', data }))
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, month, attempt]);

  const ideas = load.status === 'ready' ? load.data.ideas : [];
  const visible = ideas.filter((idea) => !dismissed.includes(idea.id));
  const hero = visible.find((idea) => idea.monthlyImpactMinor > 0) ?? null;
  const others = visible.filter((idea) => idea !== hero);

  const tryIt = (idea: SavingsIdeaResponse) =>
    navigate('/forecast', {
      state: { categoryId: idea.categoryId, amountMinor: idea.monthlyImpactMinor },
    });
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

  const suggestions = [
    t('coach.chip.save'),
    t('coach.chip.score'),
    t('coach.chip.goals'),
    t('coach.chip.first'),
  ];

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
            className="ml-1 inline-flex min-h-10 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('home.tryAgain')}
          </button>
        </p>
      )}

      {note && !hidden && <CoachNoteCard note={note} name={name} onNotNow={hide} />}

      {load.status === 'ready' && (
        <>
          {hero && (
            <section
              aria-label={t('coach.hero')}
              className="mt-4 rounded-2xl bg-emerald-800 p-5 text-white"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-100">
                {t('coach.hero')}
              </p>
              <h2 className="mt-1 font-display text-xl font-semibold">{words(hero).title}</h2>
              <p className="mt-1 text-emerald-50">{words(hero).why}</p>
              <p className="mt-1 text-sm text-emerald-100">
                {t('forecast.ideas.calculation', { method: words(hero).method })}
              </p>
              <button
                type="button"
                onClick={() => tryIt(hero)}
                className="mt-3 rounded-xl bg-white px-4 py-2 font-medium text-emerald-800"
              >
                {t('forecast.ideas.try')}
              </button>
            </section>
          )}

          {visible.length === 0 && (
            <div className="mt-4 rounded-2xl border border-gray-200 bg-white shadow-sm p-4 text-gray-700">
              <p>{ideas.length === 0 ? t('forecast.ideas.empty') : t('coach.noneLeft')}</p>
              <TuneLink level={load.data.level} />
            </div>
          )}

          {others.length > 0 && (
            <div className="mt-6">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-base font-semibold">{t('coach.more')}</h2>
                <TuneLink level={load.data.level} />
              </div>
              <ul className="mt-2 flex flex-col gap-3">
                {others.map((idea) => (
                  <SwipeRow
                    as="li"
                    key={idea.id}
                    className="rounded-2xl border border-gray-200 bg-white shadow-sm"
                    contentClassName="p-4 text-sm"
                    left={{
                      label: t('coach.notNow'),
                      name: t('coach.notNowName', { title: words(idea).title }),
                      icon: swipeIcons.later,
                      tone: 'light',
                      onAction: () => dismiss(idea),
                    }}
                    right={
                      idea.monthlyImpactMinor > 0
                        ? {
                            label: t('forecast.ideas.try'),
                            name: t('forecast.ideas.tryName', { title: words(idea).title }),
                            icon: swipeIcons.check,
                            tone: 'gold',
                            onAction: () => tryIt(idea),
                          }
                        : undefined
                    }
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="font-medium">{words(idea).title}</h3>
                      {idea.monthlyImpactMinor > 0 && (
                        <span className="whitespace-nowrap font-semibold text-emerald-800">
                          {t('coach.impact', { amount: money(idea.monthlyImpactMinor) })}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-gray-700">{words(idea).why}</p>
                    <p className="mt-1 rounded bg-gray-50 px-2 py-1 text-gray-600">
                      {t('forecast.ideas.calculation', { method: words(idea).method })}
                    </p>
                    <div className="mt-2 flex gap-3">
                      {idea.monthlyImpactMinor > 0 && (
                        <button
                          type="button"
                          onClick={() => tryIt(idea)}
                          aria-label={t('forecast.ideas.tryName', { title: words(idea).title })}
                          className="inline-flex min-h-10 items-center rounded-xl border border-emerald-500 bg-white px-3 text-sm font-medium text-emerald-700 hover:bg-emerald-50"
                        >
                          {t('forecast.ideas.try')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => dismiss(idea)}
                        aria-label={t('coach.notNowName', { title: words(idea).title })}
                        className="inline-flex min-h-10 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
                      >
                        {t('coach.notNow')}
                      </button>
                    </div>
                  </SwipeRow>
                ))}
              </ul>
            </div>
          )}

          {hero && (
            <p className="mt-2">
              <button
                type="button"
                onClick={() => dismiss(hero)}
                aria-label={t('coach.notNowName', { title: words(hero).title })}
                className="inline-flex min-h-10 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                {t('coach.notNow')}
              </button>
            </p>
          )}
        </>
      )}

      <p className="mt-6 text-xs text-gray-600">{t('coach.disclaimer')}</p>
      <AskCoach suggestions={suggestions} />
      {lastDismissed && (
        <UndoToast
          message={t('coach.putAside', { title: lastDismissed.title })}
          onUndo={bringBack}
        />
      )}
    </section>
  );
}

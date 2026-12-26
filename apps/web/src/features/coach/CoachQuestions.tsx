import type { GoalResponse, HealthScoreResponse, SavingsIdeaResponse } from '@pennypeak/shared';
import { useState } from 'react';
import { useT } from '../../i18n/translate';
import { formatDayMonth } from '../../format';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { goalAdvice } from '../goals/goalText';
import { factorDetail, TIP_KEY } from '../home/healthText';
import { ideaText } from './ideaText';

const QUESTIONS = ['save', 'score', 'goals'] as const;
type Question = (typeof QUESTIONS)[number];

interface CoachQuestionsProps {
  ideas: readonly SavingsIdeaResponse[];
  goals: readonly GoalResponse[];
}

/**
 * Three questions with an answer built from the person's own numbers, in their own language.
 * There is no box to type in until a real AI model stands behind it (ADR-064).
 */
export function CoachQuestions({ ideas, goals }: CoachQuestionsProps) {
  const { authedGet } = useAuth();
  const { t, language, category } = useT();
  const [asked, setAsked] = useState<Question | null>(null);
  const [health, setHealth] = useState<HealthScoreResponse | null>(null);
  const [failed, setFailed] = useState(false);

  function ask(question: Question) {
    setAsked(question);
    if (question !== 'score' || health) return;
    setFailed(false);
    authedGet<HealthScoreResponse>('/health-score')
      .then(setHealth)
      .catch(() => setFailed(true));
  }

  function answer(question: Question): string[] {
    if (question === 'save') {
      const best = ideas[0];
      if (!best) return [t('forecast.ideas.empty')];
      const words = ideaText(best, { t, language, category });
      return [words.title, t('forecast.ideas.calculation', { method: words.method })];
    }
    if (question === 'goals') {
      const open = goals.filter((goal) => !goal.archived);
      if (open.length === 0) return [t('goals.empty')];
      return open.map((goal) => `${goal.name}: ${goalAdvice(goal, formatMoney, t)}`);
    }
    if (failed) return [t('forecast.coach.failed')];
    if (!health) return [t('home.loading')];
    if (health.score === null) {
      return [
        health.readyOn
          ? t('ready.score', { day: formatDayMonth(health.readyOn) })
          : t('hs.addIncome'),
      ];
    }
    const weakest = health.improvements[0];
    return [
      t('hs.scoreAria', { score: health.score }),
      ...(weakest ? [factorDetail(weakest, t), t(TIP_KEY[weakest.key])] : []),
    ];
  }

  return (
    <section
      aria-labelledby="ask-title"
      className="mt-6 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
    >
      <h2 id="ask-title" className="font-display text-base font-semibold">
        {t('forecast.coach.title')}
      </h2>
      <div className="mt-2 flex flex-wrap gap-2">
        {QUESTIONS.map((question) => (
          <button
            key={question}
            type="button"
            aria-pressed={asked === question}
            onClick={() => ask(question)}
            className="min-h-12 rounded-full border border-gray-300 bg-white px-4 text-left text-sm font-medium aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50"
          >
            {t(`coach.chip.${question}`)}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {asked && (
          <div key={asked} className="pp-wipe-left mt-3 flex flex-col gap-1 text-sm">
            {answer(asked).map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

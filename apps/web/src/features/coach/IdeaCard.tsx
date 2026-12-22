import type { GoalResponse, SavingsIdeaResponse } from '@pennypeak/shared';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { swipeIcons, SwipeRow } from '../../components/SwipeRow';
import { Expand } from '../../motion/Expand';
import { CutSlider } from './CutSlider';
import { ideaText } from './ideaText';

interface IdeaCardProps {
  idea: SavingsIdeaResponse;
  /** The idea worth most stands out. */
  first: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  goals: readonly GoalResponse[];
  onNotNow: () => void;
}

/** One savings idea. A tap opens the reason, the calculation and a slider to try it. */
export function IdeaCard({ idea, first, open, onToggle, goals, onNotNow }: IdeaCardProps) {
  const { t, language, category } = useT();
  const words = ideaText(idea, { t, language, category });
  const notNow = t('coach.notNowName', { title: words.title });
  return (
    <SwipeRow
      as="li"
      data-open={open}
      disabled={open}
      className="rounded-2xl border border-gray-200 bg-white shadow-sm"
      contentClassName="px-4"
      left={{
        label: t('coach.notNow'),
        name: notNow,
        icon: swipeIcons.later,
        tone: 'light',
        onAction: onNotNow,
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(!open)}
        className="flex min-h-16 w-full items-center justify-between gap-3 py-3 text-left"
      >
        <span className="min-w-0">
          {first && (
            <span className="block text-xs font-semibold text-emerald-700">{t('coach.hero')}</span>
          )}
          <span className={`block font-medium ${first ? 'font-display text-lg' : ''}`}>
            {words.title}
          </span>
        </span>
        {idea.monthlyImpactMinor > 0 && (
          <span className="shrink-0 font-semibold text-emerald-800">
            {t('coach.impact', { amount: formatMoney(idea.monthlyImpactMinor) })}
          </span>
        )}
      </button>
      <Expand open={open}>
        <div className="pb-4 text-sm">
          <p className="text-gray-700">{words.why}</p>
          <p className="mt-2 text-gray-600">
            {t('forecast.ideas.calculation', { method: words.method })}
          </p>
          {idea.monthlyImpactMinor > 0 && (
            <CutSlider
              name={category(idea.categoryName)}
              startMinor={idea.monthlyImpactMinor}
              usualMinor={idea.params?.avgMinor ?? idea.monthlyImpactMinor * 3}
              goals={goals}
            />
          )}
          <button
            type="button"
            onClick={onNotNow}
            aria-label={notNow}
            className="mt-3 min-h-12 rounded-xl border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            {t('coach.notNow')}
          </button>
        </div>
      </Expand>
    </SwipeRow>
  );
}

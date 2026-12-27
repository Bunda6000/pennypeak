import { dateFormat } from '../../i18n/dates';
import type { CoachNoteResponse } from '@pennypeak/shared';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { formatMonth } from '../spending/months';
import { GoalMove } from './GoalMove';
import { noteWords } from './noteText';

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
  const { t, language } = useT();
  const money = (minor: number) => formatMoney(minor);
  const words = noteWords(note, t, money, formatMonth(note.month));
  const dateText = dateFormat(language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());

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

      <GoalMove goal={note.goal} onNotNow={onNotNow} />
      <p className="mt-1 text-xs text-gray-600">
        {t('coach.note.footnote', { days: note.daysElapsed })}
      </p>
    </section>
  );
}

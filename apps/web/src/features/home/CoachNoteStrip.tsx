import { Link } from 'react-router';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { goalStrip, stripWords } from '../coach/noteText';
import { useCoachNote } from '../coach/useCoachNote';

/** One line under the Home hero: the coach's note for today, linking to the Coach page. Shows nothing without a note. */
export function CoachNoteStrip({ enabled }: { enabled: boolean }) {
  const { t } = useT();
  const { note, calm, hidden } = useCoachNote(enabled);
  // A category that is too high is already on Home, in "Above your usual".
  const text = calm
    ? goalStrip(calm.goal, t, formatMoney)
    : note && stripWords(note, t, formatMoney);
  if (!enabled || !text || hidden) return null;
  return (
    <Link
      to="/coach"
      data-testid="coach-strip"
      className="mt-4 flex min-h-12 items-center gap-3 rounded-2xl border border-gray-200 bg-white px-4 py-3 shadow-sm hover:bg-gray-50"
    >
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-full bg-emerald-800 text-sm font-semibold text-white"
      >
        C
      </span>
      <span className="text-sm">
        <span className="block text-xs font-semibold uppercase tracking-wide text-gray-600">
          {t('coach.note.label')}
        </span>
        <span className="text-gray-900">{text}</span>
      </span>
    </Link>
  );
}

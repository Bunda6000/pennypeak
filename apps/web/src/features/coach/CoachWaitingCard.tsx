import type { SpendingKnownResponse } from '@pennypeak/shared';
import { useT } from '../../i18n/translate';
import { SpendingGuessButton } from '../home/SpendingGuess';
import { QUIET_DAYS } from '../home/spendingKnown';

/** Instead of a note while too little is known: the coach does not praise what it cannot see. */
export function CoachWaitingCard({ waiting }: { waiting: SpendingKnownResponse }) {
  const { t } = useT();
  const quiet = waiting.quietDays !== null && waiting.quietDays >= QUIET_DAYS;
  const text =
    waiting.known === 'unknown'
      ? t('coach.wait.unknown')
      : quiet
        ? t('coach.wait.quiet', { days: waiting.quietDays! })
        : t('coach.wait.few', { days: waiting.entryDays, needed: waiting.neededDays });
  return (
    <section
      aria-labelledby="coach-waiting"
      className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"
    >
      <h2 id="coach-waiting" className="font-display text-xl font-semibold">
        {t('coach.wait.title')}
      </h2>
      <p className="mt-1 text-gray-700">{text}</p>
      {(waiting.known === 'unknown' || quiet) && <SpendingGuessButton />}
    </section>
  );
}

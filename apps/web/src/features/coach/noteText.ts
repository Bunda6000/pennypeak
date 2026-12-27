import type { CoachNoteResponse } from '@pennypeak/shared';
import type { MessageKey } from '../../i18n/messages';
import type { Params } from '../../i18n/translate';

type Translate = (key: MessageKey, params?: Params) => string;

const share = (percent: number) => (percent / 100).toFixed(2);

/** The words of a note, from its numbers. Everything shown is worked out from the figures the API sent. */
export function noteWords(
  note: CoachNoteResponse,
  t: Translate,
  money: (minor: number) => string,
  monthName: string,
) {
  const under = note.gapMinor >= 0;
  const gap = money(Math.abs(note.gapMinor));
  const spentPct = Math.round((note.spentMinor / note.plannedMinor) * 100);
  const common = {
    month: monthName,
    gone: note.monthSharePercent,
    spentPct,
    planned: money(note.plannedMinor),
  };
  const leftMinor = Math.abs(note.projectedLeftMinor);
  const projectedCalc = {
    spent: money(note.spentMinor),
    share: share(note.monthSharePercent),
    projected: money(note.projectedMinor),
    planned: money(note.plannedMinor),
  };

  return {
    headline: t(`coach.note.headline.${note.status}`, { amount: gap }),
    text: t(`coach.note.text.${note.status}`, {
      ...common,
      left: money(leftMinor),
      over: money(leftMinor),
    }),
    calcExpected: t(under ? 'coach.note.calc.under' : 'coach.note.calc.over', {
      planned: money(note.plannedMinor),
      gone: note.monthSharePercent,
      expected: money(note.expectedMinor),
      spent: money(note.spentMinor),
      gap,
    }),
    calcProjected:
      note.projectedLeftMinor >= 0
        ? t('coach.note.calc.left', { ...projectedCalc, left: money(leftMinor) })
        : t('coach.note.calc.overrun', { ...projectedCalc, over: money(leftMinor) }),
  };
}

/** What the money left over would do for a goal, in words. */
export function goalWords(
  goal: NonNullable<CoachNoteResponse['goal']>,
  t: Translate,
  money: (minor: number) => string,
) {
  const amount = money(goal.amountMinor);
  const sooner = goal.monthsSooner;
  const line =
    sooner === null
      ? t('coach.note.goal.start', { amount, goal: goal.name })
      : t(sooner === 1 ? 'coach.note.goal.one' : 'coach.note.goal.other', {
          amount,
          goal: goal.name,
          n: sooner,
        });
  const calc =
    goal.monthsBefore === null || goal.monthsAfter === null
      ? t('coach.note.goalCalc.nopace', {
          remaining: money(goal.remainingMinor),
          amount,
          rest: money(goal.restMinor),
        })
      : t('coach.note.goalCalc.pace', {
          remaining: money(goal.remainingMinor),
          rest: money(goal.restMinor),
          pace: money(goal.paceMinor),
          before: goal.monthsBefore,
          after: goal.monthsAfter,
        });
  return { line, calc };
}

/** The one line shown under the Home hero. */
export function stripWords(
  note: CoachNoteResponse,
  t: Translate,
  money: (minor: number) => string,
): string {
  const goal = goalStrip(note.goal, t, money);
  if (goal) return goal;
  return t(`home.strip.${note.status}`, { amount: money(Math.abs(note.gapMinor)) });
}

/** What the money left over could do for a goal, in one line; null when it brings nothing closer. */
export function goalStrip(
  goal: CoachNoteResponse['goal'],
  t: Translate,
  money: (minor: number) => string,
): string | null {
  if (!goal || goal.monthsSooner === null) return null;
  return t(goal.monthsSooner === 1 ? 'home.strip.goal.one' : 'home.strip.goal.other', {
    amount: money(goal.amountMinor),
    goal: goal.name,
    n: goal.monthsSooner,
  });
}

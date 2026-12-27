import {
  categoryName,
  type CoachCategoryResponse,
  type CoachNoteResponse,
  type PushLanguage,
} from '@pennypeak/shared';
import type { PushMessage } from './push.sender.js';

const LOCALE: Record<PushLanguage, string> = { en: 'en', mk: 'mk', de: 'de', fr: 'fr' };

interface Words {
  title: string;
  test: string;
  goalOne: string;
  goalMany: string;
  under: string;
  over: string;
  category: string;
}

const WORDS: Record<PushLanguage, Words> = {
  en: {
    title: 'PennyPeak coach',
    test: 'Notifications are on. This is how the coach will reach you.',
    goalOne: '{amount} could bring your {goal} 1 month closer.',
    goalMany: '{amount} could bring your {goal} {n} months closer.',
    under: 'You are {amount} under your spending pace.',
    over: 'You are {amount} over your spending pace.',
    category: '{name}: {amount} more than usual by now.',
  },
  mk: {
    title: 'Тренер на PennyPeak',
    test: 'Известувањата се вклучени. Вака тренерот ќе ве контактира.',
    goalOne: 'Со {amount} вашата цел „{goal}“ е 1 месец поблиску.',
    goalMany: 'Со {amount} вашата цел „{goal}“ е {n} месеци поблиску.',
    under: 'Сте {amount} под вашето темпо на трошење.',
    over: 'Сте {amount} над вашето темпо на трошење.',
    category: '{name}: {amount} повеќе од вообичаено досега.',
  },
  de: {
    title: 'PennyPeak-Coach',
    test: 'Benachrichtigungen sind an. So meldet sich der Coach bei dir.',
    goalOne: 'Mit {amount} rückt „{goal}“ 1 Monat näher.',
    goalMany: 'Mit {amount} rückt „{goal}“ {n} Monate näher.',
    under: 'Du liegst {amount} unter deinem Ausgabentempo.',
    over: 'Du liegst {amount} über deinem Ausgabentempo.',
    category: '{name}: {amount} mehr als bis jetzt üblich.',
  },
  fr: {
    title: 'Coach PennyPeak',
    test: 'Les notifications sont activées. Voici comment le coach vous contactera.',
    goalOne: 'Avec {amount}, « {goal} » avance de 1 mois.',
    goalMany: 'Avec {amount}, « {goal} » avance de {n} mois.',
    under: 'Vous êtes {amount} sous votre rythme de dépenses.',
    over: 'Vous êtes {amount} au-dessus de votre rythme de dépenses.',
    category: '{name} : {amount} de plus que d’habitude à ce jour.',
  },
};

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

/** An amount in hundredths in the person's currency: 46600 → "$466". */
export function formatPushMoney(minor: number, currency: string, language: PushLanguage): string {
  // Whole amounts drop the cents ("$466"), as in the app.
  const digits = minor % 100 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat(LOCALE[language], {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

/** The message for a device that wants to check that notifications arrive. */
export function testMessage(language: PushLanguage): PushMessage {
  return { title: WORDS[language].title, body: WORDS[language].test, url: '/coach' };
}

/**
 * The daily note as a notification, or null when there is nothing worth interrupting for:
 * only a pace that is clearly under or over the plan is sent.
 */
export function noteMessage(
  note: CoachNoteResponse,
  currency: string,
  language: PushLanguage,
): PushMessage | null {
  if (note.status === 'on_track') return null;
  const words = WORDS[language];
  const money = (minor: number) => formatPushMoney(minor, currency, language);
  const body =
    goalBody(note.goal, currency, language) ??
    fill(note.status === 'under' ? words.under : words.over, {
      amount: money(Math.abs(note.gapMinor)),
    });
  return { title: words.title, body, url: '/coach' };
}

function goalBody(
  goal: CoachNoteResponse['goal'],
  currency: string,
  language: PushLanguage,
): string | null {
  if (!goal || goal.monthsSooner === null) return null;
  const words = WORDS[language];
  return fill(goal.monthsSooner === 1 ? words.goalOne : words.goalMany, {
    amount: formatPushMoney(goal.amountMinor, currency, language),
    goal: goal.name,
    n: goal.monthsSooner,
  });
}

/** Nothing is too high and money is left over: only worth a message when it helps a goal. */
export function calmMessage(
  goal: CoachNoteResponse['goal'],
  currency: string,
  language: PushLanguage,
): PushMessage | null {
  const body = goalBody(goal, currency, language);
  return body === null ? null : { title: WORDS[language].title, body, url: '/coach' };
}

/** A category above its usual. */
export function categoryMessage(
  { category }: CoachCategoryResponse,
  currency: string,
  language: PushLanguage,
): PushMessage {
  const words = WORDS[language];
  const above = category.spentMinor - (category.usualByNowMinor ?? 0);
  return {
    title: words.title,
    body: fill(words.category, {
      name: categoryName(category.categoryName, language),
      amount: formatPushMoney(Math.round(above / 100) * 100, currency, language),
    }),
    url: '/coach',
  };
}

import type { CategorySpendingResponse } from './category-spending.js';
import { z } from 'zod';
import type { SpendingKnownResponse } from './summary.js';

export const coachQuestionSchema = z.object({
  question: z.string().trim().min(2).max(500),
});
export type CoachQuestionData = z.infer<typeof coachQuestionSchema>;

/** One piece of data the answer is built on, so the user can see where it came from (NM-80). */
export interface CoachFactResponse {
  /** Which engine tool produced it. */
  source: 'health_score' | 'savings_ideas' | 'goals';
  text: string;
}

/** The coach always explains: what it says, why, and the numbers behind it. */
export interface CoachAnswerResponse {
  answer: string;
  why: string;
  facts: CoachFactResponse[];
  /** Which provider wrote the answer: "rules" today, an LLM later. */
  provider: string;
}

/** What the proactive coach note says, as numbers only: the screen writes the words in the person's language and currency. */
export interface CoachNoteResponse {
  /** "YYYY-MM". */
  month: string;
  status: 'under' | 'on_track' | 'over';
  plannedMinor: number;
  spentMinor: number;
  expectedMinor: number;
  /** expected − spent: positive when under pace. */
  gapMinor: number;
  monthSharePercent: number;
  projectedMinor: number;
  /** planned − projected: positive means money left over at this pace. */
  projectedLeftMinor: number;
  daysElapsed: number;
  goal: {
    goalId: string;
    name: string;
    savedMinor: number;
    targetMinor: number;
    remainingMinor: number;
    paceMinor: number;
    /** The amount to put aside. */
    amountMinor: number;
    completionBefore: string | null;
    completionAfter: string | null;
    monthsBefore: number | null;
    /** What the goal still needs after the amount went in. */
    restMinor: number;
    monthsAfter: number | null;
    monthsSooner: number | null;
  } | null;
}

/** The category that is furthest above its usual or its limit (ADR-076). */
export interface CoachCategoryResponse {
  category: CategorySpendingResponse;
  /** "YYYY-MM". */
  month: string;
  day: number;
  daysInMonth: number;
  /** A limit worth trying; null when it has one, or nothing would be gained. */
  suggestedLimitMinor: number | null;
}

/** No category is above its usual, and what is left covers the rest of a usual month. */
export interface CoachCalmResponse {
  day: number;
  daysInMonth: number;
  leftMinor: number;
  usualRestMinor: number;
  /** What the difference would do for the goal that matters most. */
  goal: CoachNoteResponse['goal'];
}

/**
 * What the coach says today. `category` comes first, then `calm`; `note` (the pace of all spending)
 * is for when categories cannot be compared.
 */
export interface CoachNoteEnvelope {
  note: CoachNoteResponse | null;
  /** Set when there is money to judge, but too little is known of what was spent (ADR-073). */
  waiting: SpendingKnownResponse | null;
  category: CoachCategoryResponse | null;
  calm: CoachCalmResponse | null;
  /** Left to spend this month; null while that is not known well enough. */
  leftMinor: number | null;
}

/** The languages a phone notification can be written in (the app's languages). */
export const PUSH_LANGUAGES = ['en', 'mk', 'de', 'fr'] as const;
export type PushLanguage = (typeof PUSH_LANGUAGES)[number];

/** What the browser hands over when the person turns on notifications (PushSubscription.toJSON()). */
export const pushSubscribeSchema = z.object({
  endpoint: z.url().max(2048).startsWith('https://', 'Notifications need a secure address'),
  keys: z.object({ p256dh: z.string().min(1).max(512), auth: z.string().min(1).max(512) }),
  language: z.enum(PUSH_LANGUAGES).default('en'),
  /** The device's time zone, so the daily note is for the person's own day. */
  timeZone: z
    .string()
    .max(64)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }, 'Unknown time zone')
    .default('UTC'),
});
export type PushSubscribeData = z.output<typeof pushSubscribeSchema>;

export const pushUnsubscribeSchema = z.object({ endpoint: z.url().max(2048) });
export type PushUnsubscribeData = z.output<typeof pushUnsubscribeSchema>;

/** Which notifications the person wants, on every device where they are on. */
export const pushKindsSchema = z
  .object({
    /** A forwarded bill arrived. */
    newBills: z.boolean(),
    /** A bill is due in `DUE_SOON_DAYS` days, or today. */
    dueSoon: z.boolean(),
    coachNotes: z.boolean(),
    /** Sunday's balance question. An app from before it leaves it out: then it stays as it is. */
    weekly: z.boolean().optional(),
    /** A category is heading over its limit. */
    limits: z.boolean().optional(),
  })
  .strict();
export type PushKinds = z.output<typeof pushKindsSchema>;
export const DUE_SOON_DAYS = 3;

/** `publicKey` is null while the server has no VAPID keys: notifications are then unavailable. */
export interface PushConfigResponse {
  publicKey: string | null;
  /** True when the signed-in person has at least one subscribed device. */
  subscribed: boolean;
  kinds: PushKinds;
}

/** The ideas the person said "Not now" to, on any device. */
export interface DismissedIdeasResponse {
  ids: string[];
}

export const dismissedIdeasSchema = z.object({
  ids: z.array(z.string().trim().min(1).max(120)).min(1).max(200),
});
export type DismissedIdeasData = z.output<typeof dismissedIdeasSchema>;

export type HealthFactorKey =
  'savings_rate' | 'spending_ratio' | 'goal_progress' | 'consistency' | 'emergency_fund';

/** Amounts are in hundredths. Which fields are set depends on the factor. */
export interface HealthFactorParamsResponse {
  percent?: number;
  incomeMinor?: number;
  spentMinor?: number;
  months?: number;
  good?: number;
  total?: number;
  covered?: number;
  savedMinor?: number;
  monthlyMinor?: number;
}

export interface HealthFactorResponse {
  key: HealthFactorKey;
  /** 0 to 100. */
  score: number;
  /** Share of the total, in percent; the shares add up to 100. */
  weight: number;
  /** The calculation behind the score, in English words (for connected assistants). */
  detail: string;
  /** The numbers behind it, so the app can word it in the person's language and currency. */
  params: HealthFactorParamsResponse;
  /** What would raise it. */
  tip: string;
}

/** The one move worth most right now (NM-62), with what it adds to the score. */
export interface HealthNextStepResponse {
  kind: 'emergency_fund';
  /** Hundredths to put into savings. */
  amountMinor: number;
  /** Points the score gains, found by scoring again with that money saved. */
  points: number;
}

/** The financial health score of NM-51: 0 to 100 with its parts, so the number is never a mystery. */
export interface HealthScoreResponse {
  /** Null until there is a whole month with income and known spending (ADR-073). */
  score: number | null;
  label: 'excellent' | 'good' | 'fair' | 'needs_attention' | null;
  /** The months the score looked at, oldest first ("YYYY-MM"). */
  months: string[];
  factors: HealthFactorResponse[];
  improvements: HealthFactorResponse[];
  /** Null when there is no score yet or no step worth suggesting. */
  nextStep: HealthNextStepResponse | null;
  /** "YYYY-MM-DD": the first day there can be a score; null when there is one, or no income yet. */
  readyOn: string | null;
  /** What all goals together hold now. */
  savedMinor: number;
}

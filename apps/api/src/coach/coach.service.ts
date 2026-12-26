import { coachNote, formatMinor, type NoteGoal } from '@pennypeak/finance-engine';
import { Inject, Injectable } from '@nestjs/common';
import type { CoachAnswerResponse, CoachFactResponse, CoachNoteEnvelope } from '@pennypeak/shared';
import { Clock } from '../common/clock.js';
import { deviceDay } from '../common/device-day.js';
import { GoalsService } from '../goals/goals.service.js';
import { HealthScoreService } from '../health-score/health-score.service.js';
import { InsightsService } from '../insights/insights.service.js';
import { LeftToSpendService } from '../summary/left-to-spend.service.js';
import { COACH_PROVIDER, type CoachProvider } from './coach.provider.js';

/**
 * The coach (NM-80): the engine tools collect the facts, the provider only words them.
 * Every number in an answer therefore comes from the same calculations the screens use.
 */
@Injectable()
export class CoachService {
  constructor(
    private readonly health: HealthScoreService,
    private readonly insights: InsightsService,
    private readonly goals: GoalsService,
    private readonly left: LeftToSpendService,
    private readonly clock: Clock,
    @Inject(COACH_PROVIDER) private readonly provider: CoachProvider,
  ) {}

  async ask(userId: string, question: string): Promise<CoachAnswerResponse> {
    const month = this.clock.now().toISOString().slice(0, 7);
    const [score, ideas, { goals }] = await Promise.all([
      this.health.compute(userId),
      this.insights.ideas(userId, month),
      this.goals.list(userId),
    ]);

    const health: CoachFactResponse[] = [
      ...score.factors.map((f) => ({
        source: 'health_score' as const,
        text: `${f.key.replace('_', ' ')}: ${f.score}/100 (${f.detail})`,
      })),
      ...score.improvements.slice(0, 1).map((f) => ({
        source: 'health_score' as const,
        text: `Biggest room to improve is ${f.key.replace('_', ' ')}: ${f.tip}`,
      })),
    ];
    // The last health fact is the tip, which the provider quotes.
    const ideaFacts = ideas.ideas.map((i) => ({
      source: 'savings_ideas' as const,
      text: `${i.title}. ${i.method}`,
    }));
    const goalFacts = goals
      .filter((g) => !g.archived)
      .map((g) => ({
        source: 'goals' as const,
        text:
          g.achievability === null
            ? `${g.name}: ${formatMinor(g.savedMinor)} saved, pace ${formatMinor(g.paceMinor)} a month.`
            : `${g.name}: ${g.achievability}% achievable at your pace of ${formatMinor(g.paceMinor)} a month (needs ${formatMinor(g.requiredMonthlyMinor ?? 0)}).`,
      }));

    return this.provider.answer({
      question,
      health,
      ideas: ideaFacts,
      goals: goalFacts,
      savingsPerYearMinor: ideas.totalYearlyMinor,
      score: score.score,
    });
  }

  /**
   * The proactive note for the running month: everyday spending against what is free for it once
   * bills and goals are taken off the income (ADR-063), and what the money left over at this pace
   * would do for the goal that matters most. Numbers only; the screen words them. `note` is null
   * while nothing is free for everyday spending, too few days have passed, or too little is known of
   * what was spent; `waiting` then says what is missing (ADR-073).
   */
  async note(userId: string, today?: string): Promise<CoachNoteEnvelope> {
    const day = deviceDay(this.clock.now(), today);
    const month = day.slice(0, 7);
    const [left, { goals }] = await Promise.all([
      this.left.month(userId, month, day),
      this.goals.list(userId),
    ]);
    if (left.everydayBudgetMinor <= 0) return { note: null, waiting: null };
    if (!left.paceKnown) return { note: null, waiting: left.spending };
    const noteGoals: NoteGoal[] = goals
      .filter((g) => !g.archived && g.targetMinor !== null && (g.remainingMinor ?? 0) > 0)
      .map((g) => ({
        id: g.id,
        name: g.name,
        priority: g.priority,
        savedMinor: g.savedMinor,
        targetMinor: g.targetMinor ?? 0,
        remainingMinor: g.remainingMinor ?? 0,
        paceMinor: g.paceMinor,
        completionMonth: g.completionMonth,
      }));
    const note = coachNote({
      month,
      dayOfMonth: Number(day.slice(8)),
      daysInMonth: new Date(
        Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
      ).getUTCDate(),
      plannedMinor: left.everydayBudgetMinor,
      spentMinor: left.everydayMinor,
      goals: noteGoals,
    });
    return { note, waiting: null };
  }
}

import { coachNote, formatMinor, type NoteGoal } from '@pennypeak/finance-engine';
import { Inject, Injectable } from '@nestjs/common';
import type { CoachAnswerResponse, CoachFactResponse, CoachNoteEnvelope } from '@pennypeak/shared';
import { Clock } from '../common/clock.js';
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
   * The moment the note is written for. A day the device sends ("YYYY-MM-DD", its own local date)
   * is used when it is within a day of the server's, so a phone far from UTC gets its own day and
   * a wrong or made-up date changes nothing.
   */
  private dayOf(today?: string): Date {
    const now = this.clock.now();
    if (!today || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return now;
    const asked = new Date(`${today}T12:00:00Z`);
    if (Number.isNaN(asked.getTime()) || asked.toISOString().slice(0, 10) !== today) return now;
    const offset = Math.abs(asked.getTime() - now.getTime());
    return offset <= 36 * 3_600_000 ? asked : now;
  }

  /**
   * The proactive note for the running month: everyday spending against what is free for it once
   * bills and goals are taken off the income (ADR-063), and what the money left over at this pace
   * would do for the goal that matters most. Numbers only; the screen words them. `note` is null
   * while nothing is free for everyday spending or too few days have passed.
   */
  async note(userId: string, today?: string): Promise<CoachNoteEnvelope> {
    const now = this.dayOf(today);
    const year = now.getUTCFullYear();
    const monthIndex = now.getUTCMonth();
    const month = now.toISOString().slice(0, 7);
    const [left, { goals }] = await Promise.all([
      this.left.month(userId, month),
      this.goals.list(userId),
    ]);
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
      dayOfMonth: now.getUTCDate(),
      daysInMonth: new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate(),
      plannedMinor: left.everydayBudgetMinor,
      spentMinor: left.everydayMinor,
      goals: noteGoals,
    });
    return { note };
  }
}

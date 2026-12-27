import {
  byAttention,
  coachNote,
  formatMinor,
  goalLift,
  isHigh,
  MIN_COMPARE_DAY,
  type NoteGoal,
} from '@pennypeak/finance-engine';
import { Inject, Injectable } from '@nestjs/common';
import type { CoachAnswerResponse, CoachFactResponse, CoachNoteEnvelope } from '@pennypeak/shared';
import { CategorySpendingService } from '../category-spending/category-spending.service.js';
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
    private readonly spending: CategorySpendingService,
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
   * What the coach says today (ADR-076), as numbers only; the screen words them. First the category
   * furthest above its usual or its limit. Otherwise, when nothing is too high and what is left
   * covers the rest of a usual month, that. Where categories cannot be compared, the pace of all
   * everyday spending against what is free for it (ADR-063). `waiting` says what is missing while
   * too little is known of what was spent (ADR-073).
   */
  async note(userId: string, today?: string): Promise<CoachNoteEnvelope> {
    const day = deviceDay(this.clock.now(), today);
    const month = day.slice(0, 7);
    const [left, { goals }, view] = await Promise.all([
      this.left.month(userId, month, day),
      this.goals.list(userId),
      this.spending.month(userId, month, day),
    ]);
    const answer: CoachNoteEnvelope = {
      note: null,
      waiting: null,
      category: null,
      calm: null,
      leftMinor: left.paceKnown ? left.leftMinor : null,
    };
    const { daysInMonth } = view;
    // One past its limit comes last: nothing more can be done about it this month.
    const allHigh = byAttention(view.categories).filter(isHigh);
    const high = allHigh.find((c) => c.limitState !== 'over') ?? allHigh[0];
    if (high) {
      const { suggestedLimitMinor } = await this.spending.category(userId, high.categoryId, day);
      answer.category = {
        category: high,
        month,
        day: view.day,
        daysInMonth,
        suggestedLimitMinor,
      };
    }
    if (left.everydayBudgetMinor <= 0) return answer;
    if (!left.paceKnown) return { ...answer, waiting: left.spending };
    if (high) return answer;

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
    const rest = view.usualRestMinor;
    const mostUnsorted = view.unsortedMinor * 2 > view.everydayMinor;
    if (
      rest !== null &&
      view.day >= MIN_COMPARE_DAY &&
      !mostUnsorted &&
      left.leftMinor > 0 &&
      left.leftMinor >= rest
    ) {
      answer.calm = {
        day: view.day,
        daysInMonth,
        leftMinor: left.leftMinor,
        usualRestMinor: rest,
        goal: goalLift(noteGoals, left.leftMinor - rest, month),
      };
      return answer;
    }
    answer.note = coachNote({
      month,
      dayOfMonth: view.day,
      daysInMonth,
      plannedMinor: left.everydayBudgetMinor,
      spentMinor: left.everydayMinor,
      goals: noteGoals,
    });
    return answer;
  }
}

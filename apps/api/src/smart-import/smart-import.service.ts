import { KNOWN_GAP_DAYS, MIN_SPENDING_DAYS } from '@pennypeak/finance-engine';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  BILL_AI_DAILY_LIMIT,
  maskLongNumbers,
  type ReadBillData,
  type ReadBillResponse,
  type AiStatusResponse,
  type ClassifyNamesResponse,
  type CommitImportData,
  type CommitImportResponse,
  ErrorCode,
  type MerchantRulesResponse,
  type DetectLayoutData,
  type DetectLayoutResponse,
} from '@pennypeak/shared';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { latestDay } from '../common/latest-day.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { rebalanceWeeks } from '../weekly-checks/weekly-spending.js';
import { MERCHANT_CLASSIFIER, type MerchantClassifier } from './merchant-classifier.js';

const day = (value: Date) => value.toISOString().slice(0, 10);

/**
 * Entries that already exist are matched one for one: two coffees on the same day for the same
 * price are two entries, so importing the statement again adds nothing, but importing a statement
 * with one more coffee adds exactly that one.
 */
export function takeUnseen<T>(items: readonly T[], keyOf: (item: T) => string, existing: string[]) {
  const seen = new Map<string, number>();
  for (const key of existing) seen.set(key, (seen.get(key) ?? 0) + 1);
  const fresh: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    const left = seen.get(key) ?? 0;
    if (left > 0) seen.set(key, left - 1);
    else fresh.push(item);
  }
  return fresh;
}

/** The merchant text the client sends is trimmed and lower-cased again here; never trust the client. */
export const normaliseKey = (key: string) => key.trim().toLowerCase().replace(/\s+/g, ' ');

/** A big statement can hold hundreds of shops; the default 5 seconds is too short for that. */
const COMMIT_TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 };

type RuleInput = { type: 'expense' | 'income'; categoryId?: string | null };

/**
 * Saves learned rules in a handful of queries instead of one per rule: new keys are created in one
 * go, and known keys are updated once per (type, category) with their hit count raised by one.
 */
export async function saveRules(
  tx: Pick<PrismaService, 'merchantRule'>,
  userId: string,
  rules: Map<string, RuleInput>,
): Promise<void> {
  if (rules.size === 0) return;
  const keys = [...rules.keys()];
  const known = new Set(
    (
      await tx.merchantRule.findMany({
        where: { userId, key: { in: keys } },
        select: { key: true },
      })
    ).map((r) => r.key),
  );
  const fresh = keys.filter((k) => !known.has(k));
  if (fresh.length > 0) {
    await tx.merchantRule.createMany({
      data: fresh.map((key) => {
        const rule = rules.get(key)!;
        return { userId, key, type: rule.type, categoryId: rule.categoryId ?? null };
      }),
      skipDuplicates: true,
    });
  }
  const groups = new Map<string, { rule: RuleInput; keys: string[] }>();
  for (const key of keys.filter((k) => known.has(k))) {
    const rule = rules.get(key)!;
    const id = `${rule.type}|${rule.categoryId ?? ''}`;
    const group = groups.get(id) ?? { rule, keys: [] };
    group.keys.push(key);
    groups.set(id, group);
  }
  for (const { rule, keys: groupKeys } of groups.values()) {
    await tx.merchantRule.updateMany({
      where: { userId, key: { in: groupKeys } },
      data: { type: rule.type, categoryId: rule.categoryId ?? null, hits: { increment: 1 } },
    });
  }
}

/**
 * A bank file that covers the month up to its rough number (ADR-073) replaces that number: keeping
 * both would count the same spending twice.
 */
async function dropCoveredEstimates(
  tx: Pick<PrismaService, 'transaction'>,
  userId: string,
  importedDays: readonly string[],
): Promise<void> {
  const estimates = await tx.transaction.findMany({
    where: { userId, kind: 'estimate' },
    select: { id: true, occurredOn: true },
  });
  const covered = estimates.filter((estimate) => {
    const until = day(estimate.occurredOn);
    const days = [...new Set(importedDays)].filter((d) => d.startsWith(until.slice(0, 7))).sort();
    if (days.length < MIN_SPENDING_DAYS) return false;
    const first = Number(days[0]!.slice(8));
    const last = Number(days[days.length - 1]!.slice(8));
    return first <= KNOWN_GAP_DAYS && Number(until.slice(8)) - last <= KNOWN_GAP_DAYS;
  });
  if (covered.length === 0) return;
  await tx.transaction.deleteMany({ where: { userId, id: { in: covered.map((e) => e.id) } } });
}

/** What the web app calls the "Don't import" answer; the AI may suggest it, the person confirms. */
const SKIP_CATEGORY_ID = 'skip';
const DONT_IMPORT_HINT =
  "Don't import: a transfer between the person's own accounts, a refund of a fee, or anything that is neither spending nor income";

@Injectable()
export class SmartImportService {
  private readonly logger = new Logger(SmartImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(MERCHANT_CLASSIFIER) private readonly classifier: MerchantClassifier,
  ) {}

  aiStatus(): AiStatusResponse {
    return { available: this.classifier.available };
  }

  /**
   * Asks the AI model which of the person's own categories each shop name belongs to. Only the
   * names go out; what comes back is a suggestion the person still has to confirm.
   */
  async classify(userId: string, names: string[]): Promise<ClassifyNamesResponse> {
    if (!this.classifier.available) return { available: false, failed: false, suggestions: [] };
    const categories = await this.prisma.category.findMany({
      where: { userId, archivedAt: null, group: { archivedAt: null } },
      select: { id: true, name: true, group: { select: { name: true } } },
      orderBy: [{ group: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
    });
    const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
    if (categories.length === 0) {
      this.logger.log(`AI classify skipped: no categories (${unique.length} names)`);
      return { available: true, failed: false, suggestions: [] };
    }
    try {
      const placed = await this.classifier.classify(unique, [
        ...categories.map((c) => ({ group: c.group.name, name: c.name })),
        // The last choice is "leave it out": the person sees it as the Don't import answer.
        { group: 'Not a spending or income line', name: DONT_IMPORT_HINT },
      ]);
      const suggestions = [...placed].flatMap(([name, index]) => {
        if (index === categories.length) return [{ name, categoryId: SKIP_CATEGORY_ID }];
        const category = categories[index];
        return category ? [{ name, categoryId: category.id }] : [];
      });
      this.logger.log(
        `AI classify: ${unique.length} names, ${categories.length} categories, ${suggestions.length} placed`,
      );
      return { available: true, failed: false, suggestions };
    } catch (error) {
      this.logger.warn(
        `AI suggestions failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return { available: true, failed: true, suggestions: [] };
    }
  }

  /**
   * Asks the model to read the shop, total and date from an unclear receipt's text. The person
   * gets BILL_AI_DAILY_LIMIT of these a day, counted on their own calendar day; a failed or empty
   * answer does not use one up. Long numbers are hidden again here in case the app missed any.
   */
  async readBill(userId: string, input: ReadBillData): Promise<ReadBillResponse> {
    const limit = BILL_AI_DAILY_LIMIT;
    if (!this.classifier.available) {
      return {
        available: false,
        failed: false,
        limitReached: false,
        left: limit,
        limit,
        guess: null,
      };
    }
    const now = this.clock.now();
    const earliest = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const latest = latestDay(now);
    if (input.day < earliest || input.day > latest) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.ValidationFailed,
        'Some fields are invalid.',
        {
          day: 'Use your own calendar day',
        },
      );
    }
    const where = { userId_day_kind: { userId, day: input.day, kind: 'bill' } };
    const used = (await this.prisma.aiUsage.findUnique({ where }))?.count ?? 0;
    if (used >= limit) {
      return { available: true, failed: false, limitReached: true, left: 0, limit, guess: null };
    }
    try {
      const read = await this.classifier.readBill(maskLongNumbers(input.text));
      // A date after the person's own today cannot be a purchase date.
      const guess = read && { ...read, date: read.date && read.date > latest ? null : read.date };
      const found = guess !== null && (guess.merchant || guess.total !== null || guess.date);
      if (!found) {
        this.logger.log('AI bill: nothing found');
        return {
          available: true,
          failed: false,
          limitReached: false,
          left: limit - used,
          limit,
          guess: null,
        };
      }
      await this.prisma.aiUsage.upsert({
        where,
        create: { userId, day: input.day, kind: 'bill', count: 1 },
        update: { count: { increment: 1 } },
      });
      this.logger.log(
        `AI bill: found ${[guess.merchant && 'shop', guess.total !== null && 'total', guess.date && 'date'].filter(Boolean).join(', ')}; ${used + 1} of ${limit} used`,
      );
      return {
        available: true,
        failed: false,
        limitReached: false,
        left: limit - used - 1,
        limit,
        guess,
      };
    } catch (error) {
      this.logger.warn(`AI bill failed: ${error instanceof Error ? error.message : 'unknown'}`);
      return {
        available: true,
        failed: true,
        limitReached: false,
        left: limit - used,
        limit,
        guess: null,
      };
    }
  }

  /** Asks the model which column is which in an unknown file; only headings and shares go out. */
  async detectLayout(columns: DetectLayoutData['columns']): Promise<DetectLayoutResponse> {
    if (!this.classifier.available) return { available: false, failed: false, layout: null };
    try {
      return {
        available: true,
        failed: false,
        layout: await this.classifier.detectLayout(columns),
      };
    } catch (error) {
      this.logger.warn(
        `AI layout help failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return { available: true, failed: true, layout: null };
    }
  }

  async rules(userId: string): Promise<MerchantRulesResponse> {
    const [rules, categories] = await Promise.all([
      this.prisma.merchantRule.findMany({ where: { userId }, orderBy: { hits: 'desc' } }),
      this.prisma.category.findMany({
        where: { userId, archivedAt: null },
        select: { id: true },
      }),
    ]);
    const usable = new Set(categories.map((c) => c.id));
    return {
      rules: rules
        .filter((r) => r.type === 'income' || (r.categoryId && usable.has(r.categoryId)))
        .map((r) => ({
          key: r.key,
          type: r.type as 'expense' | 'income',
          categoryId: r.categoryId,
          hits: r.hits,
        })),
    };
  }

  /**
   * Saves everything the user confirmed in one go: expenses, income and what was learned. Nothing
   * from the scanned or uploaded file itself reaches the server, only these confirmed entries.
   */
  async commit(userId: string, input: CommitImportData): Promise<CommitImportResponse> {
    const wanted = new Set([
      ...input.expenses.map((e) => e.categoryId),
      ...input.rules.flatMap((r) => (r.type === 'expense' && r.categoryId ? [r.categoryId] : [])),
    ]);
    if (wanted.size > 0) {
      const found = await this.prisma.category.findMany({
        where: { userId, id: { in: [...wanted] }, archivedAt: null },
        select: { id: true },
      });
      if (found.length !== wanted.size) {
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.ValidationFailed,
          'Some fields are invalid.',
          { categoryId: 'Choose a category' },
        );
      }
    }
    for (const rule of input.rules) {
      const needsCategory = rule.type === 'expense';
      if (needsCategory !== Boolean(rule.categoryId)) {
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.ValidationFailed,
          'Some fields are invalid.',
          { rules: 'An expense rule needs a category and an income rule must not have one' },
        );
      }
    }

    const latest = latestDay(this.clock.now());
    const inFuture = (date: string) => date > latest;
    const expenses = input.expenses.filter((e) => !inFuture(e.occurredOn));
    const incomes = input.incomes.filter((i) => !inFuture(i.receivedOn));
    let skipped = input.expenses.length - expenses.length + (input.incomes.length - incomes.length);

    const result = await this.prisma.$transaction(async (tx) => {
      let expensesAdded = 0;
      let incomesAdded = 0;

      if (expenses.length > 0) {
        const dates = expenses.map((e) => e.occurredOn).sort();
        const existing = await tx.transaction.findMany({
          where: {
            userId,
            occurredOn: {
              gte: new Date(`${dates[0]}T00:00:00Z`),
              lte: new Date(`${dates[dates.length - 1]}T00:00:00Z`),
            },
          },
          select: { occurredOn: true, amountMinor: true, note: true },
        });
        const key = (d: string, amount: number, note: string | null | undefined) =>
          `${d}|${amount}|${note ?? ''}`;
        const fresh = takeUnseen(
          expenses,
          (e) => key(e.occurredOn, e.amountMinor, e.note || null),
          existing.map((e) => key(day(e.occurredOn), Number(e.amountMinor), e.note)),
        );
        skipped += expenses.length - fresh.length;
        if (fresh.length > 0) {
          await tx.transaction.createMany({
            data: fresh.map((e) => ({
              userId,
              categoryId: e.categoryId,
              kind: e.kind ?? 'expense',
              amountMinor: e.amountMinor,
              occurredOn: new Date(`${e.occurredOn}T00:00:00Z`),
              note: e.note ? e.note : null,
            })),
          });
        }
        expensesAdded = fresh.length;
        await dropCoveredEstimates(
          tx,
          userId,
          fresh.map((e) => e.occurredOn),
        );
      }

      if (incomes.length > 0) {
        const dates = incomes.map((i) => i.receivedOn).sort();
        const existing = await tx.income.findMany({
          where: {
            userId,
            recurrence: 'one_off',
            receivedOn: {
              gte: new Date(`${dates[0]}T00:00:00Z`),
              lte: new Date(`${dates[dates.length - 1]}T00:00:00Z`),
            },
          },
          select: { receivedOn: true, amountMinor: true, name: true },
        });
        const key = (d: string, amount: number, name: string) => `${d}|${amount}|${name}`;
        const fresh = takeUnseen(
          incomes,
          (i) => key(i.receivedOn, i.amountMinor, i.name),
          existing.map((i) => key(day(i.receivedOn!), Number(i.amountMinor), i.name)),
        );
        skipped += incomes.length - fresh.length;
        if (fresh.length > 0) {
          await tx.income.createMany({
            data: fresh.map((i) => ({
              userId,
              name: i.name,
              amountMinor: i.amountMinor,
              recurrence: 'one_off' as const,
              receivedOn: new Date(`${i.receivedOn}T00:00:00Z`),
            })),
          });
        }
        incomesAdded = fresh.length;
      }

      const latest = new Map(
        [...new Map(input.rules.map((r) => [normaliseKey(r.key), r])).entries()].filter(
          ([key]) => key.length >= 2,
        ),
      );
      await saveRules(tx, userId, latest);
      await rebalanceWeeks(tx, userId);
      return { expensesAdded, incomesAdded, rulesSaved: latest.size };
    }, COMMIT_TRANSACTION_OPTIONS);

    this.logger.log(
      `import saved: ${result.expensesAdded} expenses, ${result.incomesAdded} incomes, ${result.rulesSaved} rules`,
    );
    return { ...result, skipped };
  }
}

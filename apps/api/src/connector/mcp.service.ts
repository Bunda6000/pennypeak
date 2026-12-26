import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type CreateExpenseData,
  type CreateIncomeData,
  createExpenseSchema,
  createIncomeSchema,
  ErrorCode,
  MAX_INCOME_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  monthSchema,
  payBillSchema,
  updateBillSchema,
  updateExpenseSchema,
  updateGoalSchema,
  updateIncomeSchema,
} from '@pennypeak/shared';
import { z } from 'zod';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { BillsService } from '../bills/bills.service.js';
import { CategoriesService } from '../categories/categories.service.js';
import { ForecastService } from '../forecast/forecast.service.js';
import { GoalsService } from '../goals/goals.service.js';
import { HealthScoreService } from '../health-score/health-score.service.js';
import { IncomeService } from '../income/income.service.js';
import { InsightsService } from '../insights/insights.service.js';
import { SummaryService } from '../summary/summary.service.js';
import { TransactionsService } from '../transactions/transactions.service.js';
import { ConnectorTrashService, TRASH_DAYS, type TrashKind } from './connector-trash.service.js';
import type { ConnectorScope } from './connector.repository.js';
import { USERS_REPOSITORY, type UsersRepository } from '../users/users.repository.js';

export const SUPPORTED_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_MONTH_ROWS = 200;

export interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

export type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: unknown }
  | { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } };

/** Who is asking: the person, what they allowed, and the app's name (for labels). */
export interface McpAccess {
  userId: string;
  scope: ConnectorScope;
  appName: string;
}

const RANK: Record<ConnectorScope, number> = { read: 0, write: 1, full: 2 };

interface Tool {
  name: string;
  description: string;
  /** The lowest access level that gets this tool. */
  level: ConnectorScope;
  /** Deleting is marked destructive so the chat app asks for extra care. */
  destructive?: boolean;
  inputSchema: Record<string, unknown>;
  args: z.ZodType<Record<string, unknown>>;
  run(ctx: McpAccess, args: Record<string, unknown>): Promise<unknown>;
}

const MONEY_NOTE =
  "Amounts are whole hundredths of the person's currency (1250 = 12.50); the response says which currency.";
const monthProp = { type: 'string', description: 'Month as YYYY-MM. Default: this month.' };

/**
 * A small MCP server (Model Context Protocol, JSON-RPC over HTTP, ADR-062). Every tool calls the
 * same services as the app, so the numbers and the rules match. What an app sees depends on what the
 * person allowed: read only, read and add, or full (also edit and delete).
 */
@Injectable()
export class McpService {
  private readonly tools: Tool[];

  constructor(
    private readonly summary: SummaryService,
    private readonly transactions: TransactionsService,
    private readonly insights: InsightsService,
    private readonly goals: GoalsService,
    private readonly forecast: ForecastService,
    private readonly health: HealthScoreService,
    private readonly bills: BillsService,
    private readonly categories: CategoriesService,
    private readonly income: IncomeService,
    private readonly trash: ConnectorTrashService,
    @Inject(USERS_REPOSITORY) private readonly users: UsersRepository,
    private readonly clock: Clock,
  ) {
    const month = z.object({ month: monthSchema.optional() });
    const thisMonth = (m?: unknown) =>
      typeof m === 'string' ? m : this.clock.now().toISOString().slice(0, 7);
    this.tools = [
      {
        name: 'get_summary',
        level: 'read',
        description: `Income, expenses, what is left and savings rate for one month. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: { month: monthProp } },
        args: month,
        run: ({ userId: u }, a) => this.summary.month(u, thisMonth(a.month)),
      },
      {
        name: 'list_transactions',
        level: 'read',
        description: `Expenses, newest first. With month: that month (up to ${MAX_MONTH_ROWS}). Without: the latest ones (up to 50). ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            month: monthProp,
            limit: {
              type: 'integer',
              minimum: 1,
              maximum: MAX_MONTH_ROWS,
              description: 'Most rows to return.',
            },
          },
        },
        args: z.object({
          month: monthSchema.optional(),
          limit: z.number().int().min(1).max(MAX_MONTH_ROWS).optional(),
        }),
        run: async ({ userId: u }, a) => {
          const limit = typeof a.limit === 'number' ? a.limit : undefined;
          if (typeof a.month === 'string') {
            const all = await this.transactions.listMonth(u, a.month);
            const rows = all.transactions.slice(0, limit ?? 50);
            return { ...all, transactions: rows, truncated: rows.length < all.transactions.length };
          }
          return this.transactions.listRecent(u, limit);
        },
      },
      {
        name: 'get_spending_by_category',
        level: 'read',
        description: `Where one month's money went, by category group and category, with the change from earlier months. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: { month: monthProp } },
        args: month,
        run: ({ userId: u }, a) => this.insights.breakdown(u, thisMonth(a.month)),
      },
      {
        name: 'list_goals',
        level: 'read',
        description: `Savings goals with saved amount, target, progress, needed monthly saving and estimated completion. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: {} },
        args: z.object({}),
        run: ({ userId: u }) => this.goals.list(u),
      },
      {
        name: 'get_forecast',
        level: 'read',
        description: `Projected balance and cash flow for the coming months, from income, spending and goals. forecast is null until one whole month of spending is known; say so and give readyOn, never a guess. ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            months: { type: 'integer', minimum: 1, maximum: 60, description: 'Default 12.' },
          },
        },
        args: z.object({ months: z.number().int().min(1).max(60).optional() }),
        run: ({ userId: u }, a) =>
          this.forecast.forecast(u, typeof a.months === 'number' ? a.months : 12),
      },
      {
        name: 'get_health_score',
        level: 'read',
        description:
          'Financial health score from 0 to 100 with its parts and what to improve. The score is null until one whole month of spending is known; say so and give readyOn.',
        inputSchema: { type: 'object', properties: {} },
        args: z.object({}),
        run: ({ userId: u }) => this.health.compute(u),
      },
      {
        name: 'list_bills',
        level: 'read',
        description: `Bills for one month: expected and paid amounts and due dates. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: { month: monthProp } },
        args: month,
        run: ({ userId: u }, a) => this.bills.list(u, thisMonth(a.month)),
      },
      {
        name: 'get_savings_ideas',
        level: 'read',
        description: `Ideas to save money, each with the calculation behind it. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: { month: monthProp } },
        args: month,
        run: ({ userId: u }, a) => this.insights.ideas(u, thisMonth(a.month)),
      },

      {
        name: 'list_categories',
        level: 'read',
        description:
          'Expense categories with their ids, grouped. Needed to add an expense: pick the category id from here.',
        inputSchema: { type: 'object', properties: {} },
        args: z.object({}),
        run: ({ userId: u }) => this.categories.list(u),
      },
      {
        name: 'add_expense',
        level: 'write',
        description: `Adds one expense. Get categoryId from list_categories. The entry is labelled as added by this app. ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            categoryId: { type: 'string', description: 'A category id from list_categories.' },
            amountMinor: { type: 'integer', minimum: 1, description: 'Amount in hundredths.' },
            occurredOn: { type: 'string', description: 'The day it was spent, YYYY-MM-DD.' },
            note: { type: 'string', description: `Optional, up to ${MAX_NOTE_LENGTH} characters.` },
          },
          required: ['categoryId', 'amountMinor', 'occurredOn'],
        },
        args: createExpenseSchema,
        run: ({ userId, appName }, a) => {
          const input = a as unknown as CreateExpenseData;
          return this.transactions.createExpense(userId, {
            ...input,
            note: addedByNote(input.note, appName),
          });
        },
      },
      {
        name: 'add_income',
        level: 'write',
        description: `Adds income: monthly (a salary, with startMonth and payDay) or one_off (with receivedOn). The name is labelled as added by this app. ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            recurrence: { type: 'string', enum: ['monthly', 'one_off'] },
            name: { type: 'string', description: `Up to ${MAX_INCOME_NAME_LENGTH} characters.` },
            amountMinor: { type: 'integer', minimum: 1 },
            receivedOn: { type: 'string', description: 'One-off only: YYYY-MM-DD.' },
            startMonth: { type: 'string', description: 'Monthly only: YYYY-MM.' },
            endMonth: { type: 'string', description: 'Monthly only, optional: YYYY-MM.' },
            payDay: { type: 'integer', description: 'Monthly only: day of the month.' },
          },
          required: ['recurrence', 'name', 'amountMinor'],
        },
        args: createIncomeSchema,
        run: ({ userId, appName }, a) => {
          const input = a as unknown as CreateIncomeData;
          return this.income.create(userId, {
            ...input,
            name: addedByName(input.name, appName),
          });
        },
      },
      {
        name: 'mark_bill_paid',
        level: 'write',
        description: `Marks one bill as paid by recording the payment. Get billId from list_bills. paidOn defaults to today and amountMinor to what the bill costs. ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            billId: { type: 'string' },
            paidOn: { type: 'string', description: 'YYYY-MM-DD. Optional.' },
            amountMinor: { type: 'integer', minimum: 1, description: 'Optional.' },
          },
          required: ['billId'],
        },
        args: z.object({
          billId: z.uuid(),
          paidOn: payBillSchema.shape.paidOn,
          amountMinor: payBillSchema.shape.amountMinor,
        }),
        run: ({ userId }, a) =>
          this.bills.pay(
            userId,
            String(a.billId),
            payBillSchema.parse({ paidOn: a.paidOn, amountMinor: a.amountMinor }),
          ),
      },
      {
        name: 'update_expense',
        level: 'full',
        description: `Changes an expense: category, amount, day or note. The reply includes what it was before, so it can be changed back. ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            changes: {
              type: 'object',
              properties: {
                categoryId: { type: 'string' },
                amountMinor: { type: 'integer', minimum: 1 },
                occurredOn: { type: 'string', description: 'YYYY-MM-DD.' },
                note: { type: ['string', 'null'] },
              },
            },
          },
          required: ['id', 'changes'],
        },
        args: z.object({ id: z.uuid(), changes: updateExpenseSchema }),
        run: async ({ userId }, a) => {
          const before = await this.trash.snapshot(userId, 'expense', String(a.id));
          const updated = await this.transactions.updateExpense(
            userId,
            String(a.id),
            a.changes as never,
          );
          return { updated, before: before?.payload ?? null };
        },
      },
      {
        name: 'delete_expense',
        level: 'full',
        destructive: true,
        description: `Deletes an expense. The person can put it back from PennyPeak's Settings for ${TRASH_DAYS} days. An expense that paid a bill cannot be deleted; undo the payment first.`,
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        args: z.object({ id: z.uuid() }),
        run: (ctx, a) =>
          this.deleteWithTrash(ctx, 'expense', String(a.id), () =>
            this.transactions.deleteExpense(ctx.userId, String(a.id)),
          ),
      },
      {
        name: 'update_income',
        level: 'full',
        description: `Changes an income entry (name, amount, dates, pay day). The recurrence cannot change. The reply includes what it was before. ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            changes: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                amountMinor: { type: 'integer', minimum: 1 },
                receivedOn: { type: 'string' },
                startMonth: { type: 'string' },
                endMonth: { type: ['string', 'null'] },
                payDay: { type: 'integer' },
              },
            },
          },
          required: ['id', 'changes'],
        },
        args: z.object({ id: z.uuid(), changes: updateIncomeSchema }),
        run: async ({ userId }, a) => {
          const before = await this.trash.snapshot(userId, 'income', String(a.id));
          const updated = await this.income.update(userId, String(a.id), a.changes as never);
          return { updated, before: before?.payload ?? null };
        },
      },
      {
        name: 'delete_income',
        level: 'full',
        destructive: true,
        description: `Deletes an income entry. The person can put it back from PennyPeak's Settings for ${TRASH_DAYS} days.`,
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        args: z.object({ id: z.uuid() }),
        run: (ctx, a) =>
          this.deleteWithTrash(ctx, 'income', String(a.id), () =>
            this.income.delete(ctx.userId, String(a.id)),
          ),
      },
      {
        name: 'update_goal',
        level: 'full',
        description: `Changes a savings goal: name, priority (1 high, 2 normal, 3 low), target, monthly amount, or archived. The reply includes what it was before. ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            changes: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                priority: { type: 'integer', minimum: 1, maximum: 3 },
                targetMinor: { type: 'integer', minimum: 1 },
                targetMonth: { type: 'string', description: 'YYYY-MM.' },
                monthlyMinor: { type: ['integer', 'null'] },
                archived: { type: 'boolean' },
              },
            },
          },
          required: ['id', 'changes'],
        },
        args: z.object({ id: z.uuid(), changes: updateGoalSchema }),
        run: async ({ userId }, a) => {
          const before = await this.trash.snapshot(userId, 'goal', String(a.id));
          const updated = await this.goals.update(userId, String(a.id), a.changes as never);
          return { updated, before: before?.payload ?? null };
        },
      },
      {
        name: 'delete_goal',
        level: 'full',
        destructive: true,
        description: `Deletes a savings goal with its saved amounts. The person can put it back from PennyPeak's Settings for ${TRASH_DAYS} days.`,
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        args: z.object({ id: z.uuid() }),
        run: (ctx, a) =>
          this.deleteWithTrash(ctx, 'goal', String(a.id), () =>
            this.goals.remove(ctx.userId, String(a.id)),
          ),
      },
      {
        name: 'update_bill',
        level: 'full',
        description: `Enters what the invoice says on an unpaid bill: the actual amount and the invoice reference. ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            changes: {
              type: 'object',
              properties: {
                actualAmountMinor: { type: ['integer', 'null'] },
                invoiceRef: { type: ['string', 'null'] },
              },
            },
          },
          required: ['id', 'changes'],
        },
        args: z.object({ id: z.uuid(), changes: updateBillSchema }),
        run: ({ userId }, a) => this.bills.update(userId, String(a.id), a.changes as never),
      },
      {
        name: 'undo_bill_payment',
        level: 'full',
        description:
          'Undoes the payment of a bill: the bill is unpaid again and its payment expense is removed.',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        args: z.object({ id: z.uuid() }),
        run: ({ userId }, a) => this.bills.undoPayment(userId, String(a.id)),
      },
    ];
  }

  /** Handles one JSON-RPC message. Returns null for notifications, which get no answer body. */
  async handle(access: McpAccess, message: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const id = message.id ?? null;
    const isNotification = message.id === undefined;
    if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return isNotification ? null : fail(id, -32600, 'Invalid request.');
    }
    if (isNotification) return null;
    const params = (message.params ?? {}) as Record<string, unknown>;

    switch (message.method) {
      case 'initialize': {
        const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        return ok(id, {
          protocolVersion: SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[1],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'pennypeak', title: 'PennyPeak', version: '1.0.0' },
          instructions: instructionsFor(access.scope),
        });
      }
      case 'ping':
        return ok(id, {});
      case 'tools/list':
        return ok(id, {
          tools: this.tools
            .filter((t) => RANK[t.level] <= RANK[access.scope])
            .map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
              annotations: {
                readOnlyHint: t.level === 'read',
                destructiveHint: t.destructive === true,
                openWorldHint: false,
              },
            })),
        });
      case 'tools/call':
        return ok(id, await this.call(access, params));
      default:
        return fail(id, -32601, 'Method not found.');
    }
  }

  private async call(access: McpAccess, params: Record<string, unknown>) {
    const tool = this.tools.find((t) => t.name === params.name);
    if (!tool) return toolError(`Unknown tool: ${String(params.name)}`);
    if (RANK[tool.level] > RANK[access.scope]) {
      return toolError(
        'This connection does not allow that. The person can reconnect the app and choose more access in PennyPeak.',
      );
    }
    const parsed = tool.args.safeParse(params.arguments ?? {});
    if (!parsed.success) {
      return toolError(
        `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
      );
    }
    try {
      const [result, user] = await Promise.all([
        tool.run(access, parsed.data),
        this.users.findById(access.userId),
      ]);
      const text = JSON.stringify({ currency: user?.baseCurrency ?? null, ...asObject(result) });
      return { content: [{ type: 'text', text }], isError: false };
    } catch (error) {
      // A rule of the app (not found, archived category, ...) is explained; anything else is hidden.
      if (error instanceof ApiException && error.getStatus() < 500) {
        return toolError(ruleMessage(error));
      }
      return toolError('PennyPeak could not do that right now. Try again later.');
    }
  }

  /** Copies the row to Trash, deletes it, and takes the copy back out if the delete is refused. */
  private async deleteWithTrash(
    ctx: McpAccess,
    kind: TrashKind,
    id: string,
    remove: () => Promise<void>,
  ): Promise<unknown> {
    const snapshot = await this.trash.snapshot(ctx.userId, kind, id);
    if (!snapshot) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'That item was not found.');
    }
    const trashId = await this.trash.remember(ctx.userId, kind, snapshot, ctx.appName);
    try {
      await remove();
    } catch (error) {
      await this.trash.forget(ctx.userId, trashId);
      throw error;
    }
    return {
      deleted: true,
      kind,
      label: snapshot.label,
      note: `The person can put it back in PennyPeak, in Settings, within ${TRASH_DAYS} days.`,
    };
  }
}

/** The plain sentence the app's own rule gave (the exception's body carries it). */
const ruleMessage = (error: ApiException): string => {
  const body = error.getResponse() as { error?: { message?: string } };
  return body.error?.message ?? 'That was not allowed.';
};

const instructionsFor = (scope: ConnectorScope): string => {
  const base =
    "Access to the person's PennyPeak budget. Show amounts with the currency from the response; amounts are in hundredths. This is guidance, not financial advice.";
  if (scope === 'read') return `${base} This connection is read only.`;
  if (scope === 'write') {
    return `${base} You may also add expenses and income and mark bills paid. Entries you add are labelled with your name. Say what you will add and check the amount, date and category before adding. You cannot edit or delete.`;
  }
  return `${base} You may also add, edit and delete expenses, income and goals, and change bills. Say what you will change and check it before you do. Never delete or change something that was not asked for. Deleted items can be put back by the person for ${TRASH_DAYS} days.`;
};

/** "Added by Claude" on an expense's note, within the note's length limit. */
const addedByNote = (note: string | undefined, app: string): string => {
  const tag = `Added by ${app.slice(0, 30)}`;
  if (!note) return tag;
  const suffix = ` · ${tag}`;
  return `${note.slice(0, MAX_NOTE_LENGTH - suffix.length)}${suffix}`;
};

/** An income name has no note, so the app's name goes after the name. */
const addedByName = (name: string, app: string): string => {
  const suffix = ` · via ${app.slice(0, 15)}`;
  return `${name.slice(0, MAX_INCOME_NAME_LENGTH - suffix.length)}${suffix}`;
};

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : { data: value };

const ok = (id: string | number | null, result: unknown): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id,
  result,
});
const fail = (id: string | number | null, code: number, message: string): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id,
  error: { code, message },
});
const toolError = (text: string) => ({ content: [{ type: 'text', text }], isError: true });

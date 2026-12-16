import { Inject, Injectable } from '@nestjs/common';
import { monthSchema } from '@pennypeak/shared';
import { z } from 'zod';
import { Clock } from '../common/clock.js';
import { BillsService } from '../bills/bills.service.js';
import { ForecastService } from '../forecast/forecast.service.js';
import { GoalsService } from '../goals/goals.service.js';
import { HealthScoreService } from '../health-score/health-score.service.js';
import { InsightsService } from '../insights/insights.service.js';
import { SummaryService } from '../summary/summary.service.js';
import { TransactionsService } from '../transactions/transactions.service.js';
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

interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  args: z.ZodType<Record<string, unknown>>;
  run(userId: string, args: Record<string, unknown>): Promise<unknown>;
}

const MONEY_NOTE =
  "Amounts are whole hundredths of the person's currency (1250 = 12.50); the response says which currency.";
const monthProp = { type: 'string', description: 'Month as YYYY-MM. Default: this month.' };

/**
 * A small read-only MCP server (Model Context Protocol, JSON-RPC over HTTP, ADR-062). Every tool
 * calls the same services as the app, so the numbers match. There is no tool that changes data.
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
    @Inject(USERS_REPOSITORY) private readonly users: UsersRepository,
    private readonly clock: Clock,
  ) {
    const month = z.object({ month: monthSchema.optional() });
    const thisMonth = (m?: unknown) =>
      typeof m === 'string' ? m : this.clock.now().toISOString().slice(0, 7);
    this.tools = [
      {
        name: 'get_summary',
        description: `Income, expenses, what is left and savings rate for one month. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: { month: monthProp } },
        args: month,
        run: (u, a) => this.summary.month(u, thisMonth(a.month)),
      },
      {
        name: 'list_transactions',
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
        run: async (u, a) => {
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
        description: `Where one month's money went, by category group and category, with the change from earlier months. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: { month: monthProp } },
        args: month,
        run: (u, a) => this.insights.breakdown(u, thisMonth(a.month)),
      },
      {
        name: 'list_goals',
        description: `Savings goals with saved amount, target, progress, needed monthly saving and estimated completion. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: {} },
        args: z.object({}),
        run: (u) => this.goals.list(u),
      },
      {
        name: 'get_forecast',
        description: `Projected balance and cash flow for the coming months, from income, spending and goals. ${MONEY_NOTE}`,
        inputSchema: {
          type: 'object',
          properties: {
            months: { type: 'integer', minimum: 1, maximum: 60, description: 'Default 12.' },
          },
        },
        args: z.object({ months: z.number().int().min(1).max(60).optional() }),
        run: (u, a) => this.forecast.forecast(u, typeof a.months === 'number' ? a.months : 12),
      },
      {
        name: 'get_health_score',
        description: 'Financial health score from 0 to 100 with its parts and what to improve.',
        inputSchema: { type: 'object', properties: {} },
        args: z.object({}),
        run: (u) => this.health.compute(u),
      },
      {
        name: 'list_bills',
        description: `Bills for one month: expected and paid amounts and due dates. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: { month: monthProp } },
        args: month,
        run: (u, a) => this.bills.list(u, thisMonth(a.month)),
      },
      {
        name: 'get_savings_ideas',
        description: `Ideas to save money, each with the calculation behind it. ${MONEY_NOTE}`,
        inputSchema: { type: 'object', properties: { month: monthProp } },
        args: month,
        run: (u, a) => this.insights.ideas(u, thisMonth(a.month)),
      },
    ];
  }

  /** Handles one JSON-RPC message. Returns null for notifications, which get no answer body. */
  async handle(userId: string, message: JsonRpcRequest): Promise<JsonRpcResponse | null> {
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
          instructions:
            "Read-only access to the person's PennyPeak budget. Show amounts with the currency from the response; amounts are in hundredths. This is guidance, not financial advice.",
        });
      }
      case 'ping':
        return ok(id, {});
      case 'tools/list':
        return ok(id, {
          tools: this.tools.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          })),
        });
      case 'tools/call':
        return ok(id, await this.call(userId, params));
      default:
        return fail(id, -32601, 'Method not found.');
    }
  }

  private async call(userId: string, params: Record<string, unknown>) {
    const tool = this.tools.find((t) => t.name === params.name);
    if (!tool) return toolError(`Unknown tool: ${String(params.name)}`);
    const parsed = tool.args.safeParse(params.arguments ?? {});
    if (!parsed.success) {
      return toolError(
        `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
      );
    }
    try {
      const [result, user] = await Promise.all([
        tool.run(userId, parsed.data),
        this.users.findById(userId),
      ]);
      const text = JSON.stringify({ currency: user?.baseCurrency ?? null, ...asObject(result) });
      return { content: [{ type: 'text', text }], isError: false };
    } catch {
      return toolError('PennyPeak could not read that right now. Try again later.');
    }
  }
}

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

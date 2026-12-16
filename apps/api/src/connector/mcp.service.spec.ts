import { describe, expect, it, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from '@pennypeak/shared';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { McpService } from './mcp.service.js';

class FixedClock extends Clock {
  override now() {
    return new Date('2026-12-16T10:00:00Z');
  }
}

function build() {
  const fakes = {
    summary: {
      month: vi.fn(async (_u: string, month: string) => ({ month, incomeMinor: 100000 })),
    },
    transactions: {
      createExpense: vi.fn(async (_u: string, i: unknown) => i),
      updateExpense: vi.fn(async () => ({ id: 'e1' })),
      deleteExpense: vi.fn(async () => undefined),
      listMonth: vi.fn(async (_u: string, month: string) => ({
        month,
        transactions: Array.from({ length: 5 }, (_, i) => ({ id: String(i) })),
        totalMinor: 5,
      })),
      listRecent: vi.fn(async () => ({ transactions: [] })),
    },
    insights: { breakdown: vi.fn(async () => ({})), ideas: vi.fn(async () => ({ ideas: [] })) },
    goals: { list: vi.fn(async () => ({ goals: [] })), update: vi.fn(), remove: vi.fn() },
    forecast: { forecast: vi.fn(async () => ({ months: [] })) },
    health: { compute: vi.fn(async () => ({ score: 70 })) },
    bills: {
      list: vi.fn(async () => ({ bills: [] })),
      pay: vi.fn(async () => ({ id: 'b1', status: 'paid' })),
      update: vi.fn(),
      undoPayment: vi.fn(),
    },
    categories: { list: vi.fn(async () => ({ groups: [] })) },
    income: {
      create: vi.fn(async (_u: string, i: unknown) => i),
      update: vi.fn(),
      delete: vi.fn(),
    },
    trash: {
      snapshot: vi.fn(async () => ({ label: 'Lunch', payload: { id: 'x' } })),
      remember: vi.fn(async () => 't1'),
      forget: vi.fn(async () => undefined),
    },
    users: { findById: vi.fn(async () => ({ baseCurrency: 'MKD' })) },
  };
  const mcp = new McpService(
    fakes.summary as never,
    fakes.transactions as never,
    fakes.insights as never,
    fakes.goals as never,
    fakes.forecast as never,
    fakes.health as never,
    fakes.bills as never,
    fakes.categories as never,
    fakes.income as never,
    fakes.trash as never,
    fakes.users as never,
    new FixedClock(),
  );
  return { mcp, fakes };
}

const access = (scope: 'read' | 'write' | 'full' = 'read') => ({
  userId: 'u1',
  scope,
  appName: 'Claude',
});

const rpc = (method: string, params?: unknown, id: number | undefined = 1) => ({
  jsonrpc: '2.0' as const,
  id,
  method,
  params,
});

describe('McpService', () => {
  it('answers initialize with the asked protocol version and tools', async () => {
    const { mcp } = build();
    const res = await mcp.handle(access(), rpc('initialize', { protocolVersion: '2025-06-18' }));
    expect(res).toMatchObject({
      id: 1,
      result: { protocolVersion: '2025-06-18', serverInfo: { name: 'pennypeak' } },
    });
    expect((res as { result: { capabilities: object } }).result.capabilities).toHaveProperty(
      'tools',
    );
  });

  it('gives no answer to notifications', async () => {
    const { mcp } = build();
    expect(
      await mcp.handle(access(), { jsonrpc: '2.0', method: 'notifications/initialized' }),
    ).toBeNull();
  });

  it('lists only read-only tools', async () => {
    const { mcp } = build();
    const res = (await mcp.handle(access(), rpc('tools/list'))) as {
      result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] };
    };
    const names = res.result.tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'get_summary',
        'list_transactions',
        'list_goals',
        'get_forecast',
        'get_health_score',
      ]),
    );
    expect(res.result.tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
    expect(names.some((n) => /^(add|create|update|delete|remove|set)_/.test(n))).toBe(false);
  });

  it('runs a tool for the signed-in person, defaulting to this month, and adds the currency', async () => {
    const { mcp, fakes } = build();
    const res = (await mcp.handle(
      access(),
      rpc('tools/call', { name: 'get_summary', arguments: {} }),
    )) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(fakes.summary.month).toHaveBeenCalledWith('u1', '2026-12');
    expect(res.result.isError).toBe(false);
    expect(JSON.parse(res.result.content[0]!.text)).toMatchObject({
      currency: 'MKD',
      month: '2026-12',
    });
  });

  it('limits the rows of a month listing', async () => {
    const { mcp } = build();
    const res = (await mcp.handle(
      access(),
      rpc('tools/call', { name: 'list_transactions', arguments: { month: '2026-11', limit: 2 } }),
    )) as { result: { content: { text: string }[] } };
    const body = JSON.parse(res.result.content[0]!.text);
    expect(body.transactions).toHaveLength(2);
    expect(body.truncated).toBe(true);
  });

  it('reports bad arguments and unknown tools as tool errors', async () => {
    const { mcp, fakes } = build();
    const bad = (await mcp.handle(
      access(),
      rpc('tools/call', { name: 'get_summary', arguments: { month: '12/2026' } }),
    )) as {
      result: { isError: boolean };
    };
    expect(bad.result.isError).toBe(true);
    expect(fakes.summary.month).not.toHaveBeenCalled();
    const unknown = (await mcp.handle(
      access(),
      rpc('tools/call', { name: 'delete_everything' }),
    )) as {
      result: { isError: boolean };
    };
    expect(unknown.result.isError).toBe(true);
  });

  it('hides internal errors from the chat', async () => {
    const { mcp, fakes } = build();
    fakes.goals.list.mockRejectedValueOnce(new Error('secret db detail'));
    const res = (await mcp.handle(access(), rpc('tools/call', { name: 'list_goals' }))) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0]!.text).not.toContain('secret');
  });

  it('answers unknown methods with a JSON-RPC error', async () => {
    const { mcp } = build();
    expect(await mcp.handle(access(), rpc('resources/list'))).toMatchObject({
      error: { code: -32601 },
    });
  });
});

describe('access levels', () => {
  const names = async (scope: 'read' | 'write' | 'full') => {
    const { mcp } = build();
    const res = (await mcp.handle(access(scope), rpc('tools/list'))) as {
      result: {
        tools: { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
      };
    };
    return res.result.tools;
  };

  it('gives read only no write tools, write the add tools, and full also edit and delete', async () => {
    const read = (await names('read')).map((t) => t.name);
    const write = (await names('write')).map((t) => t.name);
    const full = await names('full');
    expect(read).toContain('list_categories');
    expect(read.some((n) => /^(add|mark|update|delete|undo)_/.test(n))).toBe(false);
    expect(write).toEqual(expect.arrayContaining(['add_expense', 'add_income', 'mark_bill_paid']));
    expect(write.some((n) => /^(update|delete|undo)_/.test(n))).toBe(false);
    expect(full.map((t) => t.name)).toEqual(
      expect.arrayContaining(['delete_expense', 'update_income', 'undo_bill_payment']),
    );
    expect(full.find((t) => t.name === 'delete_goal')?.annotations.destructiveHint).toBe(true);
    expect(full.find((t) => t.name === 'add_expense')?.annotations.readOnlyHint).toBe(false);
  });

  const call = (scope: 'read' | 'write' | 'full', name: string, args: unknown, mcp = build().mcp) =>
    mcp.handle(access(scope), rpc('tools/call', { name, arguments: args })) as Promise<{
      result: { isError: boolean; content: { text: string }[] };
    }>;
  const CAT = '11111111-1111-4111-8111-111111111111';

  it('refuses a tool above the level even when the app asks for it by name', async () => {
    const { mcp, fakes } = build();
    const res = await call(
      'read',
      'add_expense',
      { categoryId: CAT, amountMinor: 500, occurredOn: '2026-12-16' },
      mcp,
    );
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0]!.text).toMatch(/does not allow/);
    expect(fakes.transactions.createExpense).not.toHaveBeenCalled();
    const del = await call('write', 'delete_expense', { id: CAT }, mcp);
    expect(del.result.isError).toBe(true);
    expect(fakes.transactions.deleteExpense).not.toHaveBeenCalled();
  });

  it('labels what it adds with the app name', async () => {
    const { mcp, fakes } = build();
    await call(
      'write',
      'add_expense',
      { categoryId: CAT, amountMinor: 500, occurredOn: '2026-12-16', note: 'Lunch' },
      mcp,
    );
    expect(fakes.transactions.createExpense).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ note: 'Lunch · Added by Claude' }),
    );
    await call(
      'write',
      'add_expense',
      { categoryId: CAT, amountMinor: 500, occurredOn: '2026-12-16' },
      mcp,
    );
    expect(fakes.transactions.createExpense).toHaveBeenLastCalledWith(
      'u1',
      expect.objectContaining({ note: 'Added by Claude' }),
    );
    await call(
      'write',
      'add_income',
      { recurrence: 'one_off', name: 'Gift', amountMinor: 1000, receivedOn: '2026-12-10' },
      mcp,
    );
    expect(fakes.income.create).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ name: 'Gift · via Claude' }),
    );
  });

  it('copies a deleted row to Trash first, and takes it back out when the delete is refused', async () => {
    const { mcp, fakes } = build();
    const ok = await call('full', 'delete_expense', { id: CAT }, mcp);
    expect(ok.result.isError).toBe(false);
    expect(fakes.trash.remember).toHaveBeenCalledWith('u1', 'expense', expect.anything(), 'Claude');
    expect(JSON.parse(ok.result.content[0]!.text)).toMatchObject({
      deleted: true,
      kind: 'expense',
    });

    fakes.transactions.deleteExpense.mockRejectedValueOnce(
      new ApiException(
        HttpStatus.CONFLICT,
        ErrorCode.Conflict,
        'This expense is the payment of a bill.',
      ),
    );
    const refused = await call('full', 'delete_expense', { id: CAT }, mcp);
    expect(refused.result.isError).toBe(true);
    expect(refused.result.content[0]!.text).toBe('This expense is the payment of a bill.');
    expect(fakes.trash.forget).toHaveBeenCalledWith('u1', 't1');
  });

  it('shows what an edit replaced, so it can be undone', async () => {
    const { mcp } = build();
    const res = await call(
      'full',
      'update_expense',
      { id: CAT, changes: { amountMinor: 900 } },
      mcp,
    );
    expect(JSON.parse(res.result.content[0]!.text)).toMatchObject({ before: { id: 'x' } });
  });
});

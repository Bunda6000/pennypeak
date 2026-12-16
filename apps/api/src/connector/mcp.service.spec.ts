import { describe, expect, it, vi } from 'vitest';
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
      listMonth: vi.fn(async (_u: string, month: string) => ({
        month,
        transactions: Array.from({ length: 5 }, (_, i) => ({ id: String(i) })),
        totalMinor: 5,
      })),
      listRecent: vi.fn(async () => ({ transactions: [] })),
    },
    insights: { breakdown: vi.fn(async () => ({})), ideas: vi.fn(async () => ({ ideas: [] })) },
    goals: { list: vi.fn(async () => ({ goals: [] })) },
    forecast: { forecast: vi.fn(async () => ({ months: [] })) },
    health: { compute: vi.fn(async () => ({ score: 70 })) },
    bills: { list: vi.fn(async () => ({ bills: [] })) },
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
    fakes.users as never,
    new FixedClock(),
  );
  return { mcp, fakes };
}

const rpc = (method: string, params?: unknown, id: number | undefined = 1) => ({
  jsonrpc: '2.0' as const,
  id,
  method,
  params,
});

describe('McpService', () => {
  it('answers initialize with the asked protocol version and tools', async () => {
    const { mcp } = build();
    const res = await mcp.handle('u1', rpc('initialize', { protocolVersion: '2025-06-18' }));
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
      await mcp.handle('u1', { jsonrpc: '2.0', method: 'notifications/initialized' }),
    ).toBeNull();
  });

  it('lists only read-only tools', async () => {
    const { mcp } = build();
    const res = (await mcp.handle('u1', rpc('tools/list'))) as {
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
      'u1',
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
      'u1',
      rpc('tools/call', { name: 'list_transactions', arguments: { month: '2026-11', limit: 2 } }),
    )) as { result: { content: { text: string }[] } };
    const body = JSON.parse(res.result.content[0]!.text);
    expect(body.transactions).toHaveLength(2);
    expect(body.truncated).toBe(true);
  });

  it('reports bad arguments and unknown tools as tool errors', async () => {
    const { mcp, fakes } = build();
    const bad = (await mcp.handle(
      'u1',
      rpc('tools/call', { name: 'get_summary', arguments: { month: '12/2026' } }),
    )) as {
      result: { isError: boolean };
    };
    expect(bad.result.isError).toBe(true);
    expect(fakes.summary.month).not.toHaveBeenCalled();
    const unknown = (await mcp.handle('u1', rpc('tools/call', { name: 'delete_everything' }))) as {
      result: { isError: boolean };
    };
    expect(unknown.result.isError).toBe(true);
  });

  it('hides internal errors from the chat', async () => {
    const { mcp, fakes } = build();
    fakes.goals.list.mockRejectedValueOnce(new Error('secret db detail'));
    const res = (await mcp.handle('u1', rpc('tools/call', { name: 'list_goals' }))) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0]!.text).not.toContain('secret');
  });

  it('answers unknown methods with a JSON-RPC error', async () => {
    const { mcp } = build();
    expect(await mcp.handle('u1', rpc('resources/list'))).toMatchObject({
      error: { code: -32601 },
    });
  });
});

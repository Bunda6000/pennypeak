import { describe, expect, it, vi } from 'vitest';
import {
  AnthropicMerchantClassifier,
  classifierFromEnv,
  parseAnswer,
  parseLayout,
} from './anthropic-merchant-classifier.js';
import { DisabledMerchantClassifier, type MerchantClassifier } from './merchant-classifier.js';
import { SmartImportService } from './smart-import.service.js';

describe('parseAnswer', () => {
  it('reads a JSON object, also inside other text', () => {
    expect(parseAnswer('Here: {"0": 2, "1": 0}', 3, 4)).toEqual(
      new Map([
        [0, 2],
        [1, 0],
      ]),
    );
  });

  it('ignores numbers outside the lists and anything that is not a number', () => {
    expect(parseAnswer('{"0": 9, "5": 1, "1": "x", "2": 1.5, "x": 1, "2": 1}', 3, 4)).toEqual(
      new Map([[2, 1]]),
    );
  });

  it('returns nothing for text without an object', () => {
    expect(parseAnswer('sorry', 3, 4).size).toBe(0);
    expect(parseAnswer('{broken', 3, 4).size).toBe(0);
  });
});

describe('AnthropicMerchantClassifier', () => {
  const categories = [
    { group: 'Food', name: 'Groceries' },
    { group: 'Transport', name: 'Fuel' },
  ];

  it('sends only names and category names, and maps the answer back to the names', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ content: [{ type: 'text', text: '{"0": 1, "1": 0}' }] })),
    );
    const classifier = new AnthropicMerchantClassifier('key', 'm', fetchImpl as never);
    const result = await classifier.classify(['BP NOVO LISICE', 'KAM 31'], categories);
    expect(result).toEqual(
      new Map([
        ['BP NOVO LISICE', 1],
        ['KAM 31', 0],
      ]),
    );
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    const sent = JSON.parse(init.body as string);
    expect(sent.messages[0].content).toContain('0: BP NOVO LISICE');
    expect(sent.messages[0].content).toContain('1: Transport / Fuel');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('key');
  });

  it('fails loudly when the provider answers with an error', async () => {
    const fetchImpl = vi.fn(async () => new Response('no', { status: 500 }));
    const classifier = new AnthropicMerchantClassifier('key', 'm', fetchImpl as never);
    await expect(classifier.classify(['x'], categories)).rejects.toThrow();
  });

  it('is off without a key and on with one', () => {
    expect(classifierFromEnv({})).toBeNull();
    expect(classifierFromEnv({ ANTHROPIC_API_KEY: '  ' })).toBeNull();
    expect(classifierFromEnv({ ANTHROPIC_API_KEY: 'k' })?.available).toBe(true);
  });
});

describe('SmartImportService.classify', () => {
  const rows = [
    { id: 'c-food', name: 'Groceries', group: { name: 'Food' } },
    { id: 'c-fuel', name: 'Fuel', group: { name: 'Transport' } },
  ];
  const prisma = { category: { findMany: vi.fn(async () => rows) } };
  const make = (classifier: MerchantClassifier) =>
    new SmartImportService(prisma as never, {} as never, classifier);

  it('says it is not available when no provider is set up', async () => {
    const service = make(new DisabledMerchantClassifier());
    expect(service.aiStatus()).toEqual({ available: false });
    expect(await service.classify('u', ['BP'])).toEqual({
      available: false,
      failed: false,
      suggestions: [],
    });
  });

  it("turns category numbers into the person's own category ids", async () => {
    const classifier: MerchantClassifier = {
      available: true,
      classify: async () => new Map([['BP', 1]]),
      detectLayout: async () => null,
    };
    expect(await make(classifier).classify('u', ['BP', 'BP', 'Unknown'])).toEqual({
      available: true,
      failed: false,
      suggestions: [{ name: 'BP', categoryId: 'c-fuel' }],
    });
  });

  it("offers Don't import as the last choice and maps it to the skip answer", async () => {
    const seen: string[][] = [];
    const classifier: MerchantClassifier = {
      available: true,
      classify: async (_names, categories) => {
        seen.push(categories.map((c) => c.name));
        return new Map([['OWN TRANSFER', categories.length - 1]]);
      },
      detectLayout: async () => null,
    };
    const reply = await make(classifier).classify('u', ['OWN TRANSFER']);
    expect(seen[0]).toHaveLength(3);
    expect(reply.suggestions).toEqual([{ name: 'OWN TRANSFER', categoryId: 'skip' }]);
  });

  it('reports a failed provider without suggesting anything', async () => {
    const classifier: MerchantClassifier = {
      available: true,
      classify: async () => {
        throw new Error('down');
      },
      detectLayout: async () => null,
    };
    expect(await make(classifier).classify('u', ['BP'])).toEqual({
      available: true,
      failed: true,
      suggestions: [],
    });
  });
});

describe('saveRules', () => {
  it('creates new keys once and raises known ones per category, not one query per rule', async () => {
    const { saveRules } = await import('./smart-import.service.js');
    const tx = {
      merchantRule: {
        findMany: vi.fn(async () => [{ key: 'tineks' }, { key: 'kam' }]),
        createMany: vi.fn<(args: { data: unknown[] }) => Promise<{ count: number }>>(async () => ({
          count: 1,
        })),
        updateMany: vi.fn<
          (args: { where: { key: { in: string[] } } }) => Promise<{ count: number }>
        >(async () => ({ count: 1 })),
      },
    };
    await saveRules(
      tx as never,
      'u',
      new Map([
        ['tineks', { type: 'expense' as const, categoryId: 'c1' }],
        ['kam', { type: 'expense' as const, categoryId: 'c1' }],
        ['bp', { type: 'expense' as const, categoryId: 'c2' }],
      ]),
    );
    expect(tx.merchantRule.createMany).toHaveBeenCalledTimes(1);
    expect(tx.merchantRule.createMany.mock.calls[0]![0].data).toEqual([
      { userId: 'u', key: 'bp', type: 'expense', categoryId: 'c2' },
    ]);
    expect(tx.merchantRule.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.merchantRule.updateMany.mock.calls[0]![0].where.key.in).toEqual(['tineks', 'kam']);
  });
});

describe('parseAnswer wrapped replies', () => {
  it('reads a reply wrapped in one outer object', () => {
    expect(parseAnswer('{"results": {"0": 2, "1": 1}}', 3, 4)).toEqual(
      new Map([
        [0, 2],
        [1, 1],
      ]),
    );
  });
});

describe('parseLayout', () => {
  const allowed = [2, 4, 5, 8, 9];

  it('keeps columns that were asked about', () => {
    expect(
      parseLayout('{"date": 2, "description": 4, "amount": -1, "debit": 8, "credit": 9}', allowed),
    ).toEqual({ date: 2, description: 4, amount: -1, debit: 8, credit: 9 });
  });

  it('drops numbers that were not in the request and refuses a layout with no money column', () => {
    expect(parseLayout('{"date": 2, "description": 4, "debit": 77}', allowed)).toBeNull();
    expect(parseLayout('nothing here', allowed)).toBeNull();
  });
});

describe('detectLayout', () => {
  it('sends headings and shares only, and reads the answer', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        content: [{ type: 'text', text: '{"date":3,"description":4,"amount":7}' }],
      }),
    );
    const ai = new AnthropicMerchantClassifier('k', 'm', fetchImpl as unknown as typeof fetch);
    const layout = await ai.detectLayout([
      { index: 3, heading: 'Датум', dates: 1, money: 0, text: 0 },
      { index: 4, heading: 'Примач', dates: 0, money: 0, text: 1 },
      { index: 7, heading: 'Износ', dates: 0, money: 1, text: 0 },
    ]);
    expect(layout).toEqual({ date: 3, description: 4, amount: 7, debit: -1, credit: -1 });
    const body = JSON.parse(
      String(
        (fetchImpl.mock.calls[0] as unknown[])[1]
          ? ((fetchImpl.mock.calls[0] as unknown[])[1] as { body: string }).body
          : '{}',
      ),
    ) as { messages: { content: string }[] };
    expect(body.messages[0]!.content).toContain('3: "Датум"');
  });
});

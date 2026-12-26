import { describe, expect, it, vi } from 'vitest';
import {
  AnthropicMerchantClassifier,
  classifierFromEnv,
  parseAnswer,
  parseBill,
  parseLayout,
} from './anthropic-merchant-classifier.js';
import { DisabledMerchantClassifier, type MerchantClassifier } from './merchant-classifier.js';
import { FakeClock } from '../testing/fakes.js';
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
      readBill: async () => null,
      readEmailBill: async () => '',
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
      readBill: async () => null,
      readEmailBill: async () => '',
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
      readBill: async () => null,
      readEmailBill: async () => '',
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

describe('parseBill', () => {
  it('reads a receipt reply and keeps only values that look right', () => {
    expect(parseBill('{"merchant":" Vero ","total":1240.5,"date":"2026-12-11"}')).toEqual({
      merchant: 'Vero',
      total: 1240.5,
      date: '2026-12-11',
    });
    expect(parseBill('{"merchant":null,"total":-3,"date":"2026-02-31"}')).toBeNull();
    expect(parseBill('{"merchant":"A","total":"12","date":"11.12.2026"}')).toEqual({
      merchant: 'A',
      total: null,
      date: null,
    });
    expect(parseBill('no json')).toBeNull();
  });
});

describe('SmartImportService.readBill', () => {
  const clock = new FakeClock(); // 2026-11-08
  const setup = (readBill: MerchantClassifier['readBill']) => {
    const counts = new Map<string, number>();
    const prisma = {
      aiUsage: {
        findUnique: vi.fn(async ({ where }: { where: { userId_day_kind: { day: string } } }) => {
          const n = counts.get(where.userId_day_kind.day);
          return n === undefined ? null : { count: n };
        }),
        upsert: vi.fn(async ({ where }: { where: { userId_day_kind: { day: string } } }) => {
          const day = where.userId_day_kind.day;
          counts.set(day, (counts.get(day) ?? 0) + 1);
        }),
      },
    };
    const classifier: MerchantClassifier = {
      available: true,
      classify: async () => new Map(),
      detectLayout: async () => null,
      readBill,
      readEmailBill: async () => '',
    };
    return { service: new SmartImportService(prisma as never, clock, classifier), prisma, counts };
  };
  const input = { text: 'VERO 11.12.2026 VKUPNO 1.240,00', day: '2026-11-08' };
  const found = { merchant: 'Vero', total: 1240, date: '2026-11-08' };

  it('is off without a provider', async () => {
    const service = new SmartImportService({} as never, clock, new DisabledMerchantClassifier());
    expect(await service.readBill('u', input)).toMatchObject({ available: false, guess: null });
  });

  it('counts a found answer and stops at three a day', async () => {
    const { service } = setup(async () => found);
    const first = await service.readBill('u', input);
    expect(first).toMatchObject({ guess: found, left: 2, limit: 3, limitReached: false });
    await service.readBill('u', input);
    expect((await service.readBill('u', input)).left).toBe(0);
    const fourth = await service.readBill('u', input);
    expect(fourth).toMatchObject({ limitReached: true, left: 0, guess: null });
  });

  it('does not count a failure or an empty answer', async () => {
    const failing = setup(async () => {
      throw new Error('down');
    });
    expect(await failing.service.readBill('u', input)).toMatchObject({ failed: true, left: 3 });
    expect(failing.counts.size).toBe(0);
    const empty = setup(async () => null);
    expect(await empty.service.readBill('u', input)).toMatchObject({
      failed: false,
      left: 3,
      guess: null,
    });
    expect(empty.counts.size).toBe(0);
  });

  it('hides long numbers, drops a date in the future and rejects a far-off day', async () => {
    const seen: string[] = [];
    const { service } = setup(async (text) => {
      seen.push(text);
      return { merchant: 'Vero', total: 5, date: '2026-12-30' };
    });
    const reply = await service.readBill('u', { ...input, text: 'ID 1234567890123 total 5,00' });
    expect(seen[0]).toBe('ID ############# total 5,00');
    expect(reply.guess?.date).toBeNull();
    await expect(service.readBill('u', { ...input, day: '2026-11-20' })).rejects.toThrow();
  });
});

describe('the monthly cap', () => {
  const reply = (text: string) =>
    Response.json({
      content: [{ type: 'text', text }],
      usage: { input_tokens: 3_000, output_tokens: 100 },
    });

  it('counts what every answer cost, and asks nothing once the cap is reached', async () => {
    const add = vi.fn(async () => undefined);
    const check = vi.fn(async () => undefined);
    const http = vi.fn(async () => reply('{}'));
    const ai = new AnthropicMerchantClassifier('k', 'm', http as never, { add, check });
    await ai.readEmailBill('text');
    expect(add).toHaveBeenCalledWith(3_000, 100);
    check.mockRejectedValueOnce(new Error('cap'));
    await expect(ai.readEmailBill('text')).rejects.toThrow('cap');
    expect(http).toHaveBeenCalledTimes(1);
  });
});

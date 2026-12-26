import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExchangeRates, readRates } from './exchange-rates.js';

const row = (day: string, oznaka: string, sreden: number, nomin = 1) => ({
  datum: `${day}T00:00:00`,
  oznaka,
  sreden,
  nomin,
});
const LIST = [
  row('2026-12-24', 'USD', 57.5978),
  row('2026-12-25', 'EUR', 61.4905),
  row('2026-12-25', 'USD', 57.4946),
  row('2026-12-25', 'JPY', 35.5, 100),
];
const answer = (body: unknown, status = 200) =>
  vi.fn<(url: string) => Promise<Response>>(
    async () => new Response(JSON.stringify(body), { status }),
  );

afterEach(() => vi.unstubAllGlobals());

describe('exchange rates', () => {
  it('reads the newest list, for one unit of each currency', () => {
    const rates = readRates(LIST)!;
    expect(rates.day).toBe('2026-12-25');
    expect(rates.denars.get('USD')).toBe(57.4946);
    expect(rates.denars.get('JPY')).toBeCloseTo(0.355);
    expect(readRates([])).toBeNull();
    expect(readRates({ error: 'x' })).toBeNull();
  });

  it('converts to denars, and between two other currencies', async () => {
    const fetched = answer(LIST);
    vi.stubGlobal('fetch', fetched);
    const rates = new ExchangeRates();
    expect(await rates.convert(2_000, 'USD', 'MKD', '2026-12-25')).toEqual({
      amountMinor: 114_989,
      rate: 57.4946,
      rateDay: '2026-12-25',
    });
    expect((await rates.convert(2_000, 'USD', 'EUR', '2026-12-25'))!.amountMinor).toBe(1_870);
    expect(await rates.convert(2_000, 'XXX', 'MKD', '2026-12-25')).toBeNull();
    // The same day is asked for once, with the days before it for holidays.
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(fetched.mock.calls[0]![0]).toContain('StartDate=18.12.2026&EndDate=25.12.2026');
  });

  it('has no answer when the bank has none', async () => {
    vi.stubGlobal('fetch', answer({}, 503));
    expect(await new ExchangeRates().convert(1, 'USD', 'MKD', '2026-12-25')).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('timeout')));
    expect(await new ExchangeRates().convert(1, 'USD', 'MKD', '2026-12-25')).toBeNull();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../testing/fakes.js';
import type { ExchangeRates } from './exchange-rates.js';
import { RatesController } from './rates.controller.js';

const LIST = { day: '2026-11-06', worth: { MKD: 1, EUR: 61.5 } };

describe('rates', () => {
  it('gives the list of a day, and of today for a day still to come', async () => {
    const list = vi.fn(async () => LIST as typeof LIST | null);
    // The clock says 2026-11-08.
    const rates = new RatesController({ list } as unknown as ExchangeRates, new FakeClock());
    expect(await rates.list('2026-11-06')).toEqual(LIST);
    await rates.list('2027-08-01');
    expect(list).toHaveBeenLastCalledWith('2026-11-08');
    list.mockResolvedValue(null);
    await expect(rates.list('2026-11-06')).rejects.toMatchObject({ status: 404 });
  });

  it.each(['', 'today', '1999-01-01', undefined as never])('refuses "%s"', async (day) => {
    const rates = new RatesController({} as ExchangeRates, new FakeClock());
    await expect(rates.list(day)).rejects.toMatchObject({ status: 400 });
  });
});

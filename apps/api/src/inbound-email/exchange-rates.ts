import { Injectable, Logger } from '@nestjs/common';

/**
 * Official daily middle rates of the National Bank of North Macedonia: denars for a number of units
 * of each currency. Free, no key, and nothing about the person is sent.
 */
const RATES_URL = 'https://www.nbrm.mk/KLServiceNOV/GetExchangeRate';
const TIMEOUT_MS = 5_000;
/** Looks back over holidays without a new list. */
const LOOK_BACK_DAYS = 7;
const MAX_KEPT_DAYS = 40;

interface DayRates {
  /** "YYYY-MM-DD". */
  day: string;
  /** Denars for one unit. */
  denars: Map<string, number>;
}

export interface Conversion {
  amountMinor: number;
  /** What one unit was worth. */
  rate: number;
  rateDay: string;
}

const dotted = (day: string) => day.split('-').reverse().join('.');

/** The newest list in the bank's answer; null when there is none. */
export function readRates(answer: unknown): DayRates | null {
  if (!Array.isArray(answer)) return null;
  let latest: DayRates | null = null;
  for (const row of answer as Record<string, unknown>[]) {
    const day = String(row?.datum ?? '').slice(0, 10);
    const code = String(row?.oznaka ?? '')
      .trim()
      .toUpperCase();
    const rate = Number(row?.sreden) / Number(row?.nomin);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || code.length !== 3 || !(rate > 0 && rate < Infinity)) {
      continue;
    }
    if (!latest || day > latest.day) latest = { day, denars: new Map([['MKD', 1]]) };
    if (day === latest.day) latest.denars.set(code, rate);
  }
  return latest;
}

@Injectable()
export class ExchangeRates {
  private readonly log = new Logger(ExchangeRates.name);
  private readonly kept = new Map<string, DayRates>();

  /** The amount in `to` at the rate of `day` (or the last one before it); null when there is no rate. */
  async convert(
    amountMinor: number,
    from: string,
    to: string,
    day: string,
  ): Promise<Conversion | null> {
    const rates = await this.on(day);
    const [one, other] = [rates?.denars.get(from), rates?.denars.get(to)];
    if (!rates || !one || !other) return null;
    const rate = one / other;
    const converted = Math.round(amountMinor * rate);
    return converted > 0 ? { amountMinor: converted, rate, rateDay: rates.day } : null;
  }

  private async on(day: string): Promise<DayRates | null> {
    const known = this.kept.get(day);
    if (known) return known;
    const from = new Date(Date.parse(`${day}T00:00:00Z`) - LOOK_BACK_DAYS * 86_400_000)
      .toISOString()
      .slice(0, 10);
    try {
      const reply = await fetch(
        `${RATES_URL}?StartDate=${dotted(from)}&EndDate=${dotted(day)}&format=json`,
        { signal: AbortSignal.timeout(TIMEOUT_MS) },
      );
      if (!reply.ok) throw new Error(`status ${reply.status}`);
      const rates = readRates(await reply.json());
      // Only the list of the day itself is final; an older one may still be replaced.
      if (rates?.day === day) {
        if (this.kept.size >= MAX_KEPT_DAYS) this.kept.clear();
        this.kept.set(day, rates);
      }
      return rates;
    } catch (error) {
      this.log.warn(`No exchange rates: ${error instanceof Error ? error.message : 'unknown'}`);
      return null;
    }
  }
}

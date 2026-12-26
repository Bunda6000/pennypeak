import type { RatesResponse } from '@pennypeak/shared';
import { useEffect, useState } from 'react';
import { serverGet } from '../../api/client';

/**
 * The exchange rates of a day, asked for only when `wanted`. Undefined while they are on their way,
 * null when there are none (no connection, or the bank does not answer).
 */
export function useRates(day: string, wanted: boolean): RatesResponse | null | undefined {
  const [found, setFound] = useState<{ day: string; rates: RatesResponse | null } | null>(null);
  useEffect(() => {
    if (!wanted || !day) return;
    let active = true;
    serverGet<RatesResponse>(`/rates?day=${day}`)
      .catch(() => null)
      .then((rates) => active && setFound({ day, rates }));
    return () => {
      active = false;
    };
  }, [day, wanted]);
  return found?.day === day ? found.rates : undefined;
}

import type { LeftToSpendResponse } from '@pennypeak/shared';
import { useEffect, useState } from 'react';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { currentMonth, formatMonth } from '../spending/months';

const PARTS = [
  { key: 'everydayMinor', label: 'home.part.everyday', color: 'var(--part-everyday)' },
  { key: 'billsPaidMinor', label: 'home.part.billsPaid', color: 'var(--part-bills-paid)' },
  { key: 'billsToPayMinor', label: 'home.part.billsToPay', color: 'var(--part-bills-due)' },
  { key: 'goalsMinor', label: 'home.part.goals', color: 'var(--part-goals)' },
] as const satisfies readonly {
  key: keyof LeftToSpendResponse;
  label: MessageKey;
  color: string;
}[];

interface HomeHeroProps {
  month: string;
  /** The month's net (income − expenses) in hundredths, once loaded. */
  netMinor: number | null;
  /** Changes when money moved on this page, so the number is asked for again. */
  version?: number;
}

/**
 * The big number of the page (ADR-063). This month: income minus everyday spending, bills (paid or
 * not) and what goals need. An earlier month, or one without income: what was kept.
 */
export function HomeHero({ month, netMinor, version = 0 }: HomeHeroProps) {
  const { authedGet } = useAuth();
  const { t } = useT();
  const [left, setLeft] = useState<LeftToSpendResponse | null>(null);
  const running = month === currentMonth();

  useEffect(() => {
    if (!running) return;
    let active = true;
    authedGet<LeftToSpendResponse>(`/summary/left-to-spend?month=${month}`)
      .then((response) => active && setLeft(response))
      // The hero falls back to the net; it never blocks the page.
      .catch(() => active && setLeft(null));
    return () => {
      active = false;
    };
  }, [authedGet, month, running, version]);

  const box = 'pp-hero rounded-2xl bg-emerald-900 p-4 text-white shadow-sm sm:p-5';
  const number = 'font-display mt-1 text-4xl font-bold';

  if (!running || !left || left.incomeMinor <= 0) {
    if (netMinor === null) return null;
    return (
      <div data-testid="home-hero" className={box}>
        <p className="text-sm">
          {running ? t('home.netMonth') : t('home.kept', { month: formatMonth(month) })}
        </p>
        <p className={number}>{formatMoney(netMinor)}</p>
      </div>
    );
  }

  return (
    <div role="group" aria-label={t('home.left')} data-testid="home-hero" className={box}>
      <p className="text-sm">{t(left.leftMinor < 0 ? 'home.leftOver' : 'home.left')}</p>
      <p className={number}>{formatMoney(Math.abs(left.leftMinor))}</p>
      <div
        aria-hidden="true"
        className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full bg-white/30"
      >
        {PARTS.map((part) => (
          <span
            key={part.key}
            className="pp-part"
            style={{ flexGrow: left[part.key], background: part.color }}
          />
        ))}
        <span className="pp-part" style={{ flexGrow: Math.max(0, left.leftMinor) }} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
        {PARTS.map((part) => (
          <div key={part.key} className="flex items-baseline justify-between gap-2">
            <dt className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-sm"
                style={{ background: part.color }}
              />
              {t(part.label)}
            </dt>
            <dd className="font-semibold">{formatMoney(left[part.key])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

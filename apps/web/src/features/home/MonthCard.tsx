import { type ReactNode, useRef, useState } from 'react';
import { useT } from '../../i18n/translate';
import { rubberBand } from '../../motion/motion';
import { formatMonth, shiftMonth } from '../spending/months';

/** A sideways drag this long changes the month. */
const CHANGE_AT = 60;
const START_AT = 8;

interface MonthCardProps {
  month: string;
  /** The latest month that can be shown. */
  lastMonth: string;
  onChange: (month: string) => void;
  children?: ReactNode;
}

const arrow = (path: string) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
);

/**
 * The gold card on Home. Drag it right for an earlier month and left for a later one; past the
 * running month it only stretches and springs back. The arrows do the same.
 */
export function MonthCard({ month, lastMonth, onChange, children }: MonthCardProps) {
  const { t } = useT();
  const [offset, setOffset] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const atEnd = month >= lastMonth;

  function onMove(event: React.PointerEvent) {
    const from = start.current;
    if (!from) return;
    const dx = event.clientX - from.x;
    if (offset === null) {
      if (Math.abs(event.clientY - from.y) > Math.max(Math.abs(dx), START_AT)) {
        start.current = null; // a scroll, not a swipe
        return;
      }
      if (Math.abs(dx) < START_AT) return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    setOffset(dx < 0 && atEnd ? rubberBand(dx) : dx * 0.55);
  }

  function onEnd(event: React.PointerEvent) {
    const from = start.current;
    start.current = null;
    if (offset === null || !from) return;
    setOffset(null);
    if (event.type === 'pointercancel') return;
    const dx = event.clientX - from.x;
    if (dx > CHANGE_AT) onChange(shiftMonth(month, -1));
    else if (dx < -CHANGE_AT && !atEnd) onChange(shiftMonth(month, 1));
  }

  const step = 'flex size-12 items-center justify-center rounded-xl disabled:opacity-30';
  return (
    <div
      data-testid="month-card"
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse') return;
        if ((event.target as Element).closest('button')) return;
        start.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerMove={onMove}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      style={{ translate: `${offset ?? 0}px` }}
      className={`pp-hero touch-pan-y rounded-2xl bg-emerald-900 px-4 pt-1 pb-4 text-white shadow-sm ${
        offset === null ? 'pp-spring' : ''
      }`}
    >
      <div className="-mx-3 flex items-center justify-between">
        <button
          type="button"
          aria-label={t('home.prevMonth')}
          onClick={() => onChange(shiftMonth(month, -1))}
          className={step}
        >
          {arrow('M15 5l-7 7 7 7')}
        </button>
        <h2 aria-live="polite" className="text-base font-semibold">
          {formatMonth(month)}
        </h2>
        <button
          type="button"
          aria-label={t('home.nextMonth')}
          onClick={() => onChange(shiftMonth(month, 1))}
          disabled={atEnd}
          className={step}
        >
          {arrow('M9 5l7 7-7 7')}
        </button>
      </div>
      {children}
    </div>
  );
}

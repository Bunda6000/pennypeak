import { type ReactNode, useRef, useState } from 'react';
import { rubberBand } from '../motion/motion';

const REVEAL = 96;
const SNAP_AT = 40;
const FULL_AT = 170;
const START_AT = 10;

export interface SwipeAction {
  /** Short text on the tile, e.g. "Delete". */
  label: string;
  /** What the tile's button is called for screen readers, e.g. "Delete Coffee". */
  name: string;
  icon: ReactNode;
  /** dark = the careful action, gold = the forward one, light = a quiet one. */
  tone?: 'dark' | 'gold' | 'light';
  onAction: () => void;
}

interface SwipeRowProps {
  /** Shown by swiping the row to the left: the careful action (delete, archive, undo). */
  left?: SwipeAction;
  /** Shown by swiping the row to the right: the forward action (edit, pay, try). */
  right?: SwipeAction;
  disabled?: boolean;
  /** `li` when the row is a list item of its own. */
  as?: 'li' | 'div';
  /** True while the row is open, so its neighbours can step back. */
  'data-open'?: boolean;
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}

const TONES = {
  dark: 'bg-gray-900 text-gray-50',
  gold: 'bg-emerald-300 text-gray-900',
  light: 'bg-gray-200 text-gray-900',
} as const;

const tileClass = (action: SwipeAction) =>
  `absolute inset-y-0 flex w-24 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${
    TONES[action.tone ?? 'dark']
  }`;

const svg = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export const swipeIcons = {
  archive: (
    <svg {...svg}>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8" />
      <path d="M10 12h4" />
    </svg>
  ),
  trash: (
    <svg {...svg}>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M6 6l1 14h10l1-14" />
    </svg>
  ),
  edit: (
    <svg {...svg}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" />
    </svg>
  ),
  check: (
    <svg {...svg}>
      <path d="M5 12l5 5L20 7" />
    </svg>
  ),
  info: (
    <svg {...svg}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  ),
  undo: (
    <svg {...svg}>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h11a5 5 0 010 10h-3" />
    </svg>
  ),
  later: (
    <svg {...svg}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  ),
};

/**
 * A row that slides sideways to show one action: left for the careful one, right for the forward
 * one. A short swipe opens the tile (tap it to confirm), a long swipe runs it. Everything also
 * works with buttons, so this is only a shortcut. Mouse users never swipe.
 */
export function SwipeRow({
  left,
  right,
  disabled,
  as = 'div',
  className = '',
  contentClassName = '',
  children,
  ...rest
}: SwipeRowProps) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; from: number } | null>(null);
  const moved = useRef(false);
  const Wrapper = as;

  // Past the end of the swipe, or on a side with no action, the row stretches instead of stopping.
  const min = left ? -(FULL_AT + 10) : 0;
  const max = right ? FULL_AT + 10 : 0;
  const follow = (to: number) =>
    to < min ? min + rubberBand(to - min, 36) : to > max ? max + rubberBand(to - max, 36) : to;

  function onPointerDown(event: React.PointerEvent) {
    if (disabled || event.pointerType === 'mouse') return;
    start.current = { x: event.clientX, y: event.clientY, from: offset };
    moved.current = false;
  }

  function onPointerMove(event: React.PointerEvent) {
    const s = start.current;
    if (!s) return;
    const dx = event.clientX - s.x;
    const dy = event.clientY - s.y;
    if (!moved.current) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > START_AT) {
        start.current = null; // a scroll, not a swipe
        return;
      }
      if (Math.abs(dx) < START_AT) return;
      moved.current = true;
      setDragging(true);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    setOffset(follow(s.from + dx));
  }

  function run(action: SwipeAction) {
    setOffset(0);
    action.onAction();
  }

  function onPointerUp() {
    const wasSwipe = moved.current;
    start.current = null;
    moved.current = false;
    setDragging(false);
    if (!wasSwipe) return;
    if (left && offset <= -FULL_AT) return run(left);
    if (right && offset >= FULL_AT) return run(right);
    if (left && offset <= -SNAP_AT) setOffset(-REVEAL);
    else if (right && offset >= SNAP_AT) setOffset(REVEAL);
    else setOffset(0);
  }

  const tile = offset < 0 ? left : offset > 0 ? right : undefined;

  return (
    <Wrapper data-open={rest['data-open']} className={`relative overflow-hidden ${className}`}>
      {tile && (
        <button
          type="button"
          disabled={disabled}
          aria-label={tile.name}
          onClick={() => run(tile)}
          className={`${tileClass(tile)} ${offset < 0 ? 'right-0' : 'left-0'}`}
        >
          {tile.icon}
          {tile.label}
        </button>
      )}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{
          transform: `translateX(${offset}px)`,
          transition: dragging ? 'none' : 'transform 320ms cubic-bezier(0.2, 1.2, 0.4, 1)',
          touchAction: 'pan-y',
        }}
        className={`bg-white ${contentClassName}`}
      >
        {children}
      </div>
    </Wrapper>
  );
}

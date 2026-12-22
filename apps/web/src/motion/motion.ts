import { useEffect, useState } from 'react';

/** False when the phone asks for less motion (or cannot say, as in tests): changes are then instant. */
export function motionAllowed(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * How far something moves when it is pulled `distance` past its edge: less and less, never more
 * than `limit`. It says "nothing more here" without a dead stop.
 */
export function rubberBand(distance: number, limit = 56): number {
  const pulled = Math.abs(distance);
  return Math.sign(distance) * limit * (1 - 1 / ((pulled * 0.55) / limit + 1));
}

/** Keeps something on the page until its closing motion is over. */
export function usePresence(open: boolean, closeMs = 220): { present: boolean; closing: boolean } {
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  if (!open && present && !motionAllowed()) setPresent(false);
  useEffect(() => {
    if (open || !present) return;
    const timer = setTimeout(() => setPresent(false), closeMs);
    return () => clearTimeout(timer);
  }, [open, present, closeMs]);
  return { present: open || (present && motionAllowed()), closing: !open && present };
}

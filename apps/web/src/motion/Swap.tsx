import type { ReactNode } from 'react';

/** Two icons in one spot: `on` blurs the first one into the second. */
export function Swap({ on, from, to }: { on: boolean; from: ReactNode; to: ReactNode }) {
  return (
    <span className="pp-swap" aria-hidden="true">
      <span data-shown={!on}>{from}</span>
      <span data-shown={on}>{to}</span>
    </span>
  );
}

/** How many of the twelve places are filled: rounded down, but any progress shows one coin. */
export const STACK_SIZE = 12;

export function coinsFor(progress: number): number {
  if (!Number.isFinite(progress) || progress <= 0) return 0;
  if (progress >= 1) return STACK_SIZE;
  return Math.max(1, Math.floor(progress * STACK_SIZE));
}

interface Props {
  /** 0 to 1, or more once a goal is passed. */
  progress: number;
  label: string;
}

/** A goal's progress as a stack of gold coins, one per twelfth, with dashed places for the rest. */
export function CoinStack({ progress, label }: Props) {
  const filled = coinsFor(progress);
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="coin-stack"
      data-coins={filled}
      className="pp-stack"
      style={{ height: STACK_SIZE * 7 + 40 }}
    >
      {Array.from({ length: STACK_SIZE }, (_, i) =>
        i < filled ? (
          <div key={i} className="pp-stack-coin" style={{ ['--i' as string]: i }}>
            {i === filled - 1 && (
              <svg viewBox="0 0 40 14" aria-hidden="true" className="pp-stack-peak">
                <path
                  d="M3 12C8 11 10 6 13 3C15 1 16 2 18 5C19 7 20 8 22 7C24 9 25 11 29 12"
                  fill="none"
                  stroke="#5a3b08"
                  strokeOpacity=".75"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </div>
        ) : (
          <div key={i} className="pp-stack-slot" style={{ ['--i' as string]: i }} />
        ),
      )}
    </div>
  );
}

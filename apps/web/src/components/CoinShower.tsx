/** Fixed pieces so the shower looks the same every time: left %, width px, delay s, turn deg. */
const PIECES = [
  [12, 26, 0, 360],
  [24, 34, 0.35, -300],
  [36, 22, 0.1, 420],
  [47, 30, 0.7, -360],
  [58, 26, 0.2, 300],
  [69, 34, 0.55, -420],
  [80, 22, 0.05, 360],
  [90, 30, 0.45, -300],
  [18, 30, 0.9, -360],
  [30, 22, 1.1, 420],
  [42, 34, 0.95, 300],
  [53, 22, 1.25, -420],
  [64, 30, 1.0, 360],
  [75, 26, 1.35, -300],
  [86, 34, 0.8, 420],
  [6, 22, 1.5, -360],
] as const;

/** How long the shower plays before it is removed, in milliseconds. */
export const SHOWER_MS = 4000;

/** Coins that fall over a goal card the moment the goal is reached. Decorative only. */
export function CoinShower() {
  return (
    <div className="pp-shower" aria-hidden="true" data-testid="coin-shower">
      {PIECES.map(([left, width, delay, turn], i) => (
        <span
          key={i}
          className="pp-shower-coin"
          style={{
            left: `${left}%`,
            ['--w' as string]: `${width}px`,
            ['--d' as string]: `${delay}s`,
            ['--r' as string]: `${turn}deg`,
          }}
        />
      ))}
      <div className="pp-shower-glint" />
    </div>
  );
}

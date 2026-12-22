/** The line icons of the menus, drawn as in the design: 24 × 24, a 1.8 stroke, no fill. */
const PATHS = {
  home: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  bills: 'M3 5h18v16H3zM3 10h18M8 2v6M16 2v6',
  goals: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z',
  forecast: 'M3 17l6-6 4 4 8-9M15 6h6v6',
  coach: 'M4 4h16v12H8l-4 4z',
  expenses: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  income: 'M12 3v14M6 11l6 6 6-6M4 21h16',
  budget: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  categories: 'M3 12V4h8l10 10-8 8zM8 8h.01',
  import: 'M12 17V4M6 10l6-6 6 6M4 21h16',
  feedback: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
  settings:
    'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM9 10a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM17 16a2 2 0 1 0 0 4a2 2 0 0 0 0-4z',
} as const;

export type NavIconName = keyof typeof PATHS;

export function NavIcon({ name, size = 22 }: { name: NavIconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

const LOGO_PEAK =
  'M17.5 39.5 C21 38 23.5 33.5 25.5 29.5 C27.5 25.5 29 22.5 31 22.5 C33 22.5 34.5 25.5 36.3 28.8 C37.3 30.5 38.6 31 40.2 30.2 C42.3 32 44 36 46.5 39.5';

/**
 * PennyPeak logo: a minted penny with the peak stamped on it.
 * Below 48 px it drops the ridges and uses a bolder line so it stays clear.
 */
export function Logo({ size = 32 }: { size?: number }) {
  const detailed = size >= 48;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="PennyPeak"
      className="shrink-0"
    >
      <rect width="64" height="64" rx="14" style={{ fill: 'var(--logo-bg)' }} />
      {detailed ? (
        <>
          <circle cx="32" cy="32" r="20.5" style={{ fill: 'var(--logo-coin)' }} />
          {/* The ridged edge: 36 round dots made by a dashed circle. */}
          <circle
            cx="32"
            cy="32"
            r="18.2"
            fill="none"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeDasharray="0 3.1765"
            strokeOpacity="0.35"
            style={{ stroke: 'var(--logo-line)' }}
          />
          <circle
            cx="32"
            cy="32"
            r="15.6"
            fill="none"
            strokeOpacity="0.22"
            strokeWidth="1"
            style={{ stroke: 'var(--logo-line)' }}
          />
          <path
            d={LOGO_PEAK}
            fill="none"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ stroke: 'var(--logo-line)' }}
          />
        </>
      ) : (
        <>
          <circle cx="32" cy="32" r="25" style={{ fill: 'var(--logo-coin)' }} />
          <g transform="translate(32 32) scale(1.28) translate(-32 -31)">
            <path
              d={LOGO_PEAK}
              fill="none"
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ stroke: 'var(--logo-line)' }}
            />
          </g>
        </>
      )}
    </svg>
  );
}

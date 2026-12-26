interface SwitchProps {
  /** What it turns on, for screen readers and as the visible line. */
  label: string;
  hint?: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}

/** A whole row that turns something on or off. */
export function Switch({ label, hint, on, disabled = false, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex min-h-12 w-full items-center justify-between gap-4 py-2 text-left disabled:opacity-60"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-gray-900">{label}</span>
        {hint && <span className="block text-xs text-gray-600">{hint}</span>}
      </span>
      <span
        aria-hidden="true"
        className={`flex h-7 w-12 shrink-0 items-center rounded-full border px-0.5 transition-colors motion-reduce:transition-none ${on ? 'justify-end border-emerald-700 bg-emerald-700' : 'justify-start border-gray-400 bg-gray-200'}`}
      >
        <span className={`size-5 rounded-full ${on ? 'bg-white' : 'bg-gray-600'}`} />
      </span>
    </button>
  );
}

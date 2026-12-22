interface TabsProps<T extends string> {
  label: string;
  /** Used for the ids: `${id}-tab-${tab}` and the panel `${id}-panel`. */
  id: string;
  tabs: readonly { id: T; label: string }[];
  active: T;
  onChange: (tab: T) => void;
}

/** A row of tabs with one marker that slides to the chosen one. */
export function Tabs<T extends string>({ label, id, tabs, active, onChange }: TabsProps<T>) {
  const index = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === active),
  );
  return (
    <div
      role="tablist"
      aria-label={label}
      className="relative mt-4 grid rounded-2xl bg-gray-100 p-1"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="pp-tab-marker absolute inset-y-1 left-1 rounded-xl border border-gray-300 bg-white shadow-sm"
        style={{
          width: `calc((100% - 8px) / ${tabs.length})`,
          translate: `${index * 100}%`,
        }}
      />
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${id}-tab-${tab.id}`}
          aria-selected={tab.id === active}
          aria-controls={`${id}-panel`}
          onClick={() => onChange(tab.id)}
          className="relative min-h-12 rounded-xl px-1 text-sm font-medium text-gray-600 aria-selected:text-gray-900"
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

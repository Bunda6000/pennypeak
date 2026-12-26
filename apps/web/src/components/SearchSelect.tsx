import { useEffect, useId, useRef, useState } from 'react';
import { useT } from '../i18n/translate';

export interface SearchOption {
  value: string;
  label: string;
  /** Other words that find it, such as its code. */
  words?: string;
}

interface Props {
  id: string;
  options: readonly SearchOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** The label of the search box. */
  search: string;
  disabled?: boolean;
  describedBy?: string;
  /** Opens the list at once, for when the person has just asked to change it. */
  startOpen?: boolean;
}

/** Lower case without accents, so "turkiye" finds "Türkiye". */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const ROW =
  'flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm text-gray-900 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-emerald-500';

/** A dropdown with a search box, for lists too long to scroll through. */
export function SearchSelect({
  id,
  options,
  value,
  onChange,
  placeholder,
  search: searchLabel,
  disabled,
  describedBy,
  startOpen = false,
}: Props) {
  const { t } = useT();
  const [open, setOpen] = useState(startOpen);
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const chosen = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const needle = plain(query.trim());
  // Names that start with what was typed come first: "mk" or "north", then the rest.
  const rank = (o: SearchOption) =>
    plain(o.label).startsWith(needle) ||
    plain(o.words ?? '')
      .split(' ')
      .includes(needle)
      ? 0
      : 1;
  const shown = needle
    ? options
        .filter((o) => plain(`${o.label} ${o.words ?? ''}`).includes(needle))
        .sort((a, b) => rank(a) - rank(b))
    : options;
  const selected = options.find((o) => o.value === value)?.label;

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    // Only the list itself scrolls to the choice, not the page.
    const row = chosen.current;
    if (row?.parentElement) row.parentElement.scrollTop = row.offsetTop - row.offsetHeight * 2;
    const close = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  function toggle() {
    setQuery('');
    setOpen(!open);
  }

  function choose(next: string) {
    onChange(next);
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        id={id}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-describedby={describedBy}
        onClick={toggle}
        className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-gray-300 bg-white px-3 py-2 text-left disabled:opacity-60"
      >
        <span className={selected ? '' : 'text-gray-600'}>{selected ?? placeholder}</span>
        <span aria-hidden="true" className={`text-gray-500 transition ${open ? 'rotate-180' : ''}`}>
          ▾
        </span>
      </button>
      {open && (
        <div id={panelId} className="mt-1 rounded-xl border border-gray-200 bg-white p-1 shadow-lg">
          <input
            ref={search}
            type="search"
            autoComplete="off"
            value={query}
            placeholder={searchLabel}
            aria-label={searchLabel}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (needle && shown[0]) choose(shown[0].value);
            }}
            className="mb-1 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900"
          />
          <div role="listbox" aria-label={placeholder} className="relative max-h-64 overflow-auto">
            {shown.map((option) => (
              <button
                key={option.value}
                ref={option.value === value ? chosen : undefined}
                type="button"
                role="option"
                aria-selected={option.value === value}
                onClick={() => choose(option.value)}
                className={`${ROW} ${option.value === value ? 'font-semibold' : ''}`}
              >
                {option.label}
              </button>
            ))}
            {shown.length === 0 && (
              <p className="px-3 py-3 text-sm text-gray-600">
                {t('pick.noMatch', { q: query.trim() })}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

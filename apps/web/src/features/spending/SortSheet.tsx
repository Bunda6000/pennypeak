import { evenSplit, splitStep } from '@pennypeak/finance-engine';
import type { WeeksToSortResponse } from '@pennypeak/shared';
import { type FormEvent, useId, useState } from 'react';
import { announceDataChanged } from '../../api/dataChanged';
import { BottomSheet } from '../../components/BottomSheet';
import { formatDayMonth, localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { editableAmount, parseMinor } from './amount';

const MOST_PICKED = 3;
const main =
  'mt-4 min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50';
const quiet = 'mt-1 min-h-12 w-full text-sm font-medium text-gray-700';
const step =
  'min-h-12 min-w-12 shrink-0 rounded-xl border border-gray-300 bg-white text-xl hover:bg-gray-50';

interface Part {
  categoryId: string;
  amountMinor: number;
}

/** One category of the week: tap + or −, or type the amount. */
function PartRow({
  name,
  value,
  most,
  by,
  onChange,
}: {
  name: string;
  value: number;
  /** All that this category can be: its own amount and what is not sorted. */
  most: number;
  by: number;
  onChange: (amountMinor: number) => void;
}) {
  const { t } = useT();
  const [text, setText] = useState<string | null>(null);
  const set = (amount: number) => onChange(Math.max(0, Math.min(most, amount)));
  return (
    <li className="flex items-center gap-2 py-2">
      <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
      <input
        inputMode="decimal"
        autoComplete="off"
        aria-label={t('sort.amount', { name })}
        value={text ?? (value / 100).toLocaleString('en-US')}
        onFocus={(event) => {
          setText(editableAmount(value));
          event.target.select();
        }}
        onChange={(event) => {
          setText(event.target.value);
          const typed = parseMinor(event.target.value, true);
          if (typed !== null) set(typed);
        }}
        onBlur={() => setText(null)}
        className="min-h-12 w-20 rounded-xl bg-transparent text-right font-semibold"
      />
      <button
        type="button"
        aria-label={t('sort.less', { name })}
        onClick={() => set(value - by)}
        className={step}
      >
        −
      </button>
      <button
        type="button"
        aria-label={t('sort.more', { name })}
        onClick={() => set(value + by)}
        className={step}
      >
        +
      </button>
    </li>
  );
}

/** "Where did it go?", for each week that is not sorted yet, the newest first (ADR-076). */
export function SortSheet({ data, onClose }: { data: WeeksToSortResponse; onClose: () => void }) {
  const { authedSend } = useAuth();
  const { t, category: label } = useT();
  const id = useId();
  const [weeks, setWeeks] = useState(data.weeks);
  const week = weeks[0]!;
  const [parts, setParts] = useState<Part[] | null>(week.start === 'first' ? null : week.split);
  const [picked, setPicked] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const nameOf = (categoryId: string) =>
    label(data.categories.find((c) => c.id === categoryId)?.name ?? '');
  const amount = formatMoney(week.totalMinor);
  const title =
    week.day === localDay()
      ? t(week.knownMinor > 0 ? 'sort.titleRest' : 'sort.title', { amount })
      : t(week.knownMinor > 0 ? 'sort.titleWeekRest' : 'sort.titleWeek', {
          amount,
          from: formatDayMonth(week.fromDay),
          to: formatDayMonth(week.day),
        });
  const known =
    week.knownMinor > 0 ? ` ${t('sort.known', { amount: formatMoney(week.knownMinor) })}` : '';

  async function save(split: Part[]) {
    setBusy(true);
    setProblem(null);
    try {
      const next = await authedSend<WeeksToSortResponse>('PUT', '/weekly-check/sort', {
        day: week.day,
        split: split.filter((part) => part.amountMinor > 0),
      });
      announceDataChanged();
      // The split just given is where the next week starts from.
      const waiting = weeks.slice(1).map((w) => w.day);
      const rest = next.weeks.filter((w) => waiting.includes(w.day));
      if (rest.length === 0) return onClose();
      setWeeks(rest);
      setParts(rest[0]!.start === 'first' ? null : rest[0]!.split);
      setPicked([]);
      setBusy(false);
    } catch {
      setProblem(t('sort.failed'));
      setBusy(false);
    }
  }

  const other = (taken: readonly string[], onPick: (categoryId: string) => void) => (
    <select
      aria-label={t('sort.other')}
      value=""
      onChange={(event) => event.target.value && onPick(event.target.value)}
      className="mt-3 min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm"
    >
      <option value="">{t('sort.other')}</option>
      {[...new Set(data.categories.map((c) => c.group))].map((group) => {
        const inGroup = data.categories.filter((c) => c.group === group && !taken.includes(c.id));
        return (
          inGroup.length > 0 && (
            <optgroup key={group} label={label(group)}>
              {inGroup.map((c) => (
                <option key={c.id} value={c.id}>
                  {label(c.name)}
                </option>
              ))}
            </optgroup>
          )
        );
      })}
    </select>
  );

  if (parts === null) {
    const offered = [...new Set([...data.common, ...picked])];
    const toggle = (categoryId: string) => {
      setProblem(null);
      setPicked((now) =>
        now.includes(categoryId)
          ? now.filter((c) => c !== categoryId)
          : now.length < MOST_PICKED
            ? [...now, categoryId]
            : now,
      );
    };
    return (
      <BottomSheet
        id={id}
        title={title}
        hint={t('sort.pick') + known}
        problem={problem}
        onClose={onClose}
        onSubmit={(event) => {
          event.preventDefault();
          if (picked.length === 0) setProblem(t('sort.pickOne'));
          else setParts(evenSplit(picked, week.totalMinor));
        }}
      >
        <div className="mt-3 flex flex-wrap gap-2">
          {offered.map((categoryId) => (
            <button
              key={categoryId}
              type="button"
              aria-pressed={picked.includes(categoryId)}
              onClick={() => toggle(categoryId)}
              className="min-h-12 rounded-full border border-gray-300 bg-white px-4 font-medium text-gray-900 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-700 aria-pressed:text-white"
            >
              {nameOf(categoryId)}
            </button>
          ))}
        </div>
        {picked.length < MOST_PICKED && other(offered, toggle)}
        <button type="submit" className={main}>
          {t('sort.next')}
        </button>
        <button type="button" onClick={onClose} className={quiet}>
          {t('week.dontKnow')}
        </button>
      </BottomSheet>
    );
  }

  const left = week.totalMinor - parts.reduce((sum, part) => sum + part.amountMinor, 0);
  const change = (categoryId: string, amountMinor: number) =>
    setParts(parts.map((p) => (p.categoryId === categoryId ? { categoryId, amountMinor } : p)));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) void save(parts);
  };
  const hint = { last: 'sort.last', ask: 'sort.ask', first: 'sort.even' } as const;
  return (
    <BottomSheet
      id={id}
      title={title}
      hint={t(hint[week.start]) + known}
      problem={problem}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
    >
      <ul className="mt-2 divide-y divide-gray-100">
        {parts.map((part) => (
          <PartRow
            key={`${week.day} ${part.categoryId}`}
            name={nameOf(part.categoryId)}
            value={part.amountMinor}
            most={part.amountMinor + left}
            by={splitStep(week.totalMinor)}
            onChange={(amountMinor) => change(part.categoryId, amountMinor)}
          />
        ))}
      </ul>
      <p className="flex justify-between border-t border-gray-100 py-3 text-gray-600">
        <span>{t('spend.unsorted')}</span>
        <span aria-live="polite" className="font-semibold">
          {formatMoney(left)}
        </span>
      </p>
      {other(
        parts.map((part) => part.categoryId),
        (categoryId) => setParts([...parts, { categoryId, amountMinor: 0 }]),
      )}
      <button type="submit" disabled={busy} className={main}>
        {t(busy ? 'common.saving' : 'sort.ok')}
      </button>
      <button
        type="button"
        disabled={busy}
        // Asked without amounts, "Not now" is an answer: it is not asked that way again.
        onClick={() => (week.start === 'ask' ? void save([]) : onClose())}
        className={quiet}
      >
        {t('country.later')}
      </button>
    </BottomSheet>
  );
}

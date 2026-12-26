import { parseMinor } from '../spending/amount';
import type { CreateGoalData, GoalKind } from '@pennypeak/shared';
import { useState, type FormEvent } from 'react';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';

interface Props {
  busy: boolean;
  onCreate: (data: CreateGoalData) => Promise<boolean>;
  onCancel: () => void;
}

const KINDS: { kind: GoalKind; title: MessageKey; text: MessageKey }[] = [
  { kind: 'target_date', title: 'goals.form.targetDate', text: 'goals.form.targetDateText' },
  { kind: 'target', title: 'goals.form.target', text: 'goals.form.targetText' },
  { kind: 'monthly', title: 'goals.form.monthly', text: 'goals.form.monthlyText' },
];

const num = (value: string): number => parseMinor(value) ?? 0;

/** The form for a new goal; which amounts it asks for depends on the kind. */
export function NewGoalForm({ busy, onCreate, onCancel }: Props) {
  const { t } = useT();
  const [kind, setKind] = useState<GoalKind>('target_date');
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [month, setMonth] = useState('');
  const [monthly, setMonthly] = useState('');
  const [starting, setStarting] = useState('');
  const [priority, setPriority] = useState<'1' | '2' | '3'>('2');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const common = {
      name,
      priority: Number(priority) as 1 | 2 | 3,
      ...(starting ? { startingMinor: num(starting) } : {}),
    };
    const data: CreateGoalData =
      kind === 'monthly'
        ? { kind, ...common, monthlyMinor: num(monthly) }
        : kind === 'target'
          ? { kind, ...common, targetMinor: num(target) }
          : { kind, ...common, targetMinor: num(target), targetMonth: month };
    await onCreate(data);
  }

  const field = 'mt-1 block w-full rounded-xl border border-gray-300 bg-white px-3 py-2';

  return (
    <form
      onSubmit={submit}
      data-hides-add
      className="mt-4 flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white shadow-sm p-4 text-sm"
    >
      <fieldset>
        <legend>{t('goals.form.how')}</legend>
        <div className="mt-1 flex flex-col gap-2">
          {KINDS.map((option) => (
            <label
              key={option.kind}
              className={`flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-3 has-focus-visible:ring-2 has-focus-visible:ring-emerald-500 ${
                kind === option.kind
                  ? 'border-emerald-700 bg-emerald-50'
                  : 'border-gray-200 bg-white'
              }`}
            >
              <input
                type="radio"
                name="goal-kind"
                value={option.kind}
                checked={kind === option.kind}
                onChange={() => setKind(option.kind)}
                className="size-5 shrink-0 accent-emerald-700"
              />
              <span>
                <span className="block font-medium">{t(option.title)}</span>
                <span className="block text-gray-600">{t(option.text)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        {t('goals.form.name')}
        <input value={name} onChange={(e) => setName(e.target.value)} className={field} />
      </label>
      {kind !== 'monthly' && (
        <label>
          {t('goals.form.targetAmount')}
          <input
            inputMode="decimal"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className={field}
          />
        </label>
      )}
      {kind === 'target_date' && (
        <label>
          {t('goals.form.reachBy')}
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className={field}
          />
        </label>
      )}
      {kind === 'monthly' && (
        <label>
          {t('goals.form.everyMonth')}
          <input
            inputMode="decimal"
            value={monthly}
            onChange={(e) => setMonthly(e.target.value)}
            className={field}
          />
        </label>
      )}
      <label>
        {t('goals.form.saved')}
        <input
          inputMode="decimal"
          value={starting}
          onChange={(e) => setStarting(e.target.value)}
          className={field}
        />
      </label>
      <label>
        {t('goals.form.priority')}
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as '1' | '2' | '3')}
          className={field}
        >
          <option value="1">{t('goals.form.high')}</option>
          <option value="2">{t('goals.form.normal')}</option>
          <option value="3">{t('goals.form.low')}</option>
        </select>
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 rounded-xl bg-emerald-700 shadow-sm hover:bg-emerald-800 px-4 py-2 text-white disabled:opacity-60"
        >
          {t('goals.form.create')}
        </button>
        <button type="button" onClick={onCancel} className="rounded-xl border px-4 py-2">
          {t('goals.form.cancel')}
        </button>
      </div>
    </form>
  );
}

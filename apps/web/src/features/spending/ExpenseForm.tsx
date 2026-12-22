import { errorKey } from '../../api/errorMessage';
import {
  type CategoryGroupResponse,
  createExpenseSchema,
  fieldErrors,
  MAX_NOTE_LENGTH,
} from '@pennypeak/shared';
import { type FormEvent, useRef, useState } from 'react';
import { ApiError } from '../../api/client';
import { localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { editableAmount, parseAmount } from './amount';
import { Expand } from '../../motion/Expand';
import { CategoryPicker } from './CategoryPicker';

export interface ExpenseValues {
  categoryId: string;
  amountMinor: number;
  occurredOn: string;
  /** Left out when empty. */
  note?: string;
}

export interface ExpenseStart {
  amountMinor: number;
  categoryId: string;
  occurredOn: string;
  note: string | null;
}

interface ExpenseFormProps {
  groups: CategoryGroupResponse[];
  /** Values to start from when editing. An empty form for today when left out. */
  initial?: ExpenseStart;
  submitLabel: string;
  /** Called with checked values. Throw the ApiError to show the server's message in the form. */
  onSave: (values: ExpenseValues) => Promise<void>;
  /** Called at the start of every attempt, valid or not. */
  onAttempt?: () => void;
  /** Called when the server says the category is gone or archived, so the list can be reloaded. */
  onCategoryUnavailable: () => void;
  /** Selects this category, and again whenever it changes ("" selects nothing). */
  preferredCategoryId?: string;
  /** Adding: after a save the amount and note are cleared, the cursor goes back to the amount. */
  clearAfterSave?: boolean;
  /** Recently used categories, shown as one-tap chips above the picker (adding only). */
  quickCategories?: { id: string; name: string }[];
  onCancel?: () => void;
  /** The short version: amount and recent categories first, the rest one tap away. */
  compact?: boolean;
}

const chip =
  'min-h-12 rounded-full border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-700 aria-pressed:text-white';

/** The expense fields. Used for adding and for editing. */
export function ExpenseForm(props: ExpenseFormProps) {
  const { groups, initial, preferredCategoryId } = props;
  const { t } = useT();
  const [amountText, setAmountText] = useState(initial ? editableAmount(initial.amountMinor) : '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? preferredCategoryId ?? '');
  const [seenPreferred, setSeenPreferred] = useState(preferredCategoryId);
  const [day, setDay] = useState(initial?.occurredOn ?? localDay());
  const [note, setNote] = useState(initial?.note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const compact = props.compact === true;
  const [showPicker, setShowPicker] = useState(!compact);
  const [showDetails, setShowDetails] = useState(!compact);
  const amountInput = useRef<HTMLInputElement>(null);

  // Follows the preferred category when it changes (React's "adjust state while rendering" pattern).
  if (preferredCategoryId !== seenPreferred) {
    setSeenPreferred(preferredCategoryId);
    if (preferredCategoryId !== undefined) setCategoryId(preferredCategoryId);
  }

  const parsed = parseAmount(amountText);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    props.onAttempt?.();
    setProblem(null);

    const found: Record<string, string> = {};
    const result = createExpenseSchema.safeParse({
      categoryId,
      amountMinor: parsed.status === 'ok' ? parsed.value : undefined,
      occurredOn: day,
      note,
    });
    if (!result.success) Object.assign(found, fieldErrors(result.error));
    // The box holds text, so a typo like "12.5" needs its own, clearer message than "Enter an amount".
    if (parsed.status === 'invalid') found.amountMinor = parsed.message;
    if (!result.success || parsed.status === 'invalid') {
      setErrors(found);
      if (found.occurredOn || found.note) setShowDetails(true);
      return;
    }
    setErrors({});

    setSaving(true);
    try {
      await props.onSave({
        categoryId,
        amountMinor: result.data.amountMinor,
        occurredOn: result.data.occurredOn,
        ...(result.data.note ? { note: result.data.note } : {}),
      });
      if (props.clearAfterSave) {
        setAmountText('');
        setNote('');
        amountInput.current?.focus();
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.details);
        const key = errorKey(error);
        setProblem(key ? t(key) : error.message);
        // The category may have been archived or removed on another device: show the current list.
        if (error.code === 'CONFLICT' || error.code === 'NOT_FOUND') {
          setCategoryId('');
          props.onCategoryUnavailable();
        }
      } else {
        setProblem(t('goals.problem'));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="flex flex-col gap-5">
      <div>
        <label
          htmlFor="amount"
          className={compact ? 'sr-only' : 'text-sm font-medium text-gray-700'}
        >
          {t('exp.amount')}
        </label>
        <input
          id="amount"
          ref={amountInput}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          autoFocus
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
          aria-invalid={errors.amountMinor ? true : undefined}
          placeholder={compact ? formatMoney(0) : undefined}
          className={
            compact
              ? 'font-display w-full border-0 bg-transparent text-center text-4xl font-bold'
              : 'mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-lg'
          }
        />
        {errors.amountMinor && (
          <p role="alert" className="text-sm text-red-700">
            {errors.amountMinor}
          </p>
        )}
      </div>

      {((props.quickCategories && props.quickCategories.length > 0) || !showPicker) && (
        <div>
          <p className={compact ? 'sr-only' : 'text-sm font-medium text-gray-700'}>
            {t('exp.quick')}
          </p>
          <div className={`mt-2 flex flex-wrap gap-2 ${compact ? 'justify-center' : ''}`}>
            {props.quickCategories?.map((quick) => (
              <button
                key={quick.id}
                type="button"
                aria-pressed={categoryId === quick.id}
                onClick={() => setCategoryId(quick.id)}
                className={chip}
              >
                {quick.name}
              </button>
            ))}
            {!showPicker && (
              <button type="button" onClick={() => setShowPicker(true)} className={chip}>
                {t(props.quickCategories?.length ? 'exp.moreCategories' : 'exp.chooseCategory')}
              </button>
            )}
          </div>
          {!showPicker && errors.categoryId && (
            <p role="alert" className="mt-1 text-center text-sm text-red-700">
              {errors.categoryId}
            </p>
          )}
        </div>
      )}

      <Expand open={showPicker}>
        <CategoryPicker
          groups={groups}
          value={categoryId}
          onChange={setCategoryId}
          error={errors.categoryId}
        />
      </Expand>

      {!showDetails && (
        <button
          type="button"
          onClick={() => setShowDetails(true)}
          className="min-h-11 self-center rounded-xl px-4 text-sm font-medium text-emerald-700 hover:bg-gray-100"
        >
          {t('exp.todayAddNote')}
        </button>
      )}
      <Expand open={showDetails}>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="day" className="text-sm font-medium text-gray-700">
              {t('exp.date')}
            </label>
            <input
              id="day"
              type="date"
              value={day}
              onChange={(event) => setDay(event.target.value)}
              aria-invalid={errors.occurredOn ? true : undefined}
              className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
            />
            {errors.occurredOn && (
              <p role="alert" className="text-sm text-red-700">
                {errors.occurredOn}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="note" className="text-sm font-medium text-gray-700">
              {t('exp.note')}
            </label>
            <input
              id="note"
              type="text"
              value={note}
              maxLength={MAX_NOTE_LENGTH}
              onChange={(event) => setNote(event.target.value)}
              className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
            />
            {errors.note && (
              <p role="alert" className="text-sm text-red-700">
                {errors.note}
              </p>
            )}
          </div>
        </div>
      </Expand>

      {problem && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {problem}
        </p>
      )}

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={saving}
          className="flex-1 min-h-11 rounded-xl bg-emerald-700 shadow-sm hover:bg-emerald-800 px-4 py-3 text-base font-medium text-white disabled:opacity-50"
        >
          {saving ? t('common.saving') : props.submitLabel}
        </button>
        {props.onCancel && (
          <button
            type="button"
            onClick={props.onCancel}
            disabled={saving}
            className="rounded-xl border border-gray-300 bg-white px-4 py-3 text-base disabled:opacity-50"
          >
            {t('common.cancel')}
          </button>
        )}
      </div>
    </form>
  );
}

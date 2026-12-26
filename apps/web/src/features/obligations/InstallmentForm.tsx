import {
  type CategoryGroupResponse,
  type CreateInstallmentData,
  createInstallmentSchema,
  type EditInstallmentData,
  editInstallmentSchema,
  fieldErrors,
  MAX_OBLIGATION_NAME_LENGTH,
  MAX_PAYEE_LENGTH,
  type ObligationResponse,
} from '@pennypeak/shared';
import { useT } from '../../i18n/translate';
import { type FormEvent, useState } from 'react';
import { ApiError } from '../../api/client';
import { localDay } from '../../format';
import { parseAmount } from '../spending/amount';
import { CategoryPicker } from '../spending/CategoryPicker';
import { previewInstallmentPlan } from './installmentText';

/** Called with checked values. Throw the ApiError to show the server's message in the form. */
type InstallmentFormProps = {
  groups: CategoryGroupResponse[];
  onCancel: () => void;
} & (
  | { initial?: undefined; onSave: (values: CreateInstallmentData) => Promise<void> }
  | { initial: ObligationResponse; onSave: (values: EditInstallmentData) => Promise<void> }
);

const input = 'mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2';
const label = 'text-sm font-medium text-gray-700';

function FieldError({ message }: { message: string | undefined }) {
  return message ? (
    <p role="alert" className="text-sm text-red-700">
      {message}
    </p>
  ) : null;
}

interface AmountFieldProps {
  id: string;
  title: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
}

function AmountField({ id, title, value, onChange, error }: AmountFieldProps) {
  return (
    <div>
      <label htmlFor={id} className={label}>
        {title}
      </label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        className={input}
      />
      <FieldError message={error} />
    </div>
  );
}

/**
 * A purchase paid to the seller in installments: the total, the first one and the regular one.
 * With `initial`, changes the details of a plan that is running.
 */
export function InstallmentForm(props: InstallmentFormProps) {
  const { groups, initial, onCancel } = props;
  const { t } = useT();
  const [name, setName] = useState(initial?.name ?? '');
  const [seller, setSeller] = useState(initial?.payee ?? '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [totalText, setTotalText] = useState('');
  const [firstText, setFirstText] = useState('');
  const [regularText, setRegularText] = useState('');
  const [dueDay, setDueDay] = useState(initial ? String(initial.dueDay) : '');
  const [startMonth, setStartMonth] = useState(localDay().slice(0, 7));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const total = parseAmount(totalText);
  const first = parseAmount(firstText);
  const regular = parseAmount(regularText);

  const preview =
    total.status === 'ok' && first.status === 'ok' && regular.status === 'ok'
      ? previewInstallmentPlan(total.value, first.value, regular.value, startMonth)
      : null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setProblem(null);

    const details = {
      name,
      payee: seller,
      categoryId: categoryId === '' ? undefined : categoryId,
      dueDay: dueDay.trim() === '' ? undefined : Number(dueDay),
    };
    if (props.initial) {
      const edited = editInstallmentSchema.safeParse(details);
      setErrors(edited.success ? {} : fieldErrors(edited.error));
      const { onSave } = props;
      if (edited.success) await save(() => onSave(edited.data));
      return;
    }

    const result = createInstallmentSchema.safeParse({
      ...details,
      startMonth,
      contractTotalMinor: total.status === 'ok' ? total.value : undefined,
      firstInstallmentMinor: first.status === 'ok' ? first.value : undefined,
      regularInstallmentMinor: regular.status === 'ok' ? regular.value : undefined,
    });
    const found: Record<string, string> = result.success ? {} : fieldErrors(result.error);
    // The boxes hold text, so a typo needs its own, clearer message than "Enter an amount".
    if (total.status === 'invalid') found.contractTotalMinor = total.message;
    if (first.status === 'invalid') found.firstInstallmentMinor = first.message;
    if (regular.status === 'invalid') found.regularInstallmentMinor = regular.message;
    if (
      !result.success ||
      total.status === 'invalid' ||
      first.status === 'invalid' ||
      regular.status === 'invalid'
    ) {
      setErrors(found);
      return;
    }
    setErrors({});
    const { onSave } = props;
    await save(() => onSave(result.data));
  }

  async function save(send: () => Promise<void>) {
    setSaving(true);
    try {
      await send();
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.details);
        setProblem(error.message);
      } else {
        setProblem(t('goals.problem'));
      }
    } finally {
      setSaving(false);
    }
  }

  const dueDayField = (
    <div>
      <label htmlFor="plan-due-day" className={label}>
        {t('isf.dueDay')}
      </label>
      <input
        id="plan-due-day"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={dueDay}
        onChange={(event) => setDueDay(event.target.value)}
        aria-invalid={errors.dueDay ? true : undefined}
        className={input}
      />
      <FieldError message={errors.dueDay} />
    </div>
  );

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="flex flex-col gap-4">
      <div>
        <label htmlFor="plan-name" className={label}>
          {t('isf.name')}
        </label>
        <input
          id="plan-name"
          type="text"
          autoFocus
          value={name}
          maxLength={MAX_OBLIGATION_NAME_LENGTH}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={errors.name ? true : undefined}
          className={input}
        />
        <FieldError message={errors.name} />
      </div>

      <div>
        <label htmlFor="plan-seller" className={label}>
          {t('isf.seller')}
        </label>
        <input
          id="plan-seller"
          type="text"
          value={seller}
          maxLength={MAX_PAYEE_LENGTH}
          onChange={(event) => setSeller(event.target.value)}
          aria-invalid={errors.payee ? true : undefined}
          className={input}
        />
        <FieldError message={errors.payee} />
      </div>

      <CategoryPicker
        groups={groups}
        value={categoryId}
        onChange={setCategoryId}
        error={errors.categoryId}
      />

      {initial ? (
        <>
          {dueDayField}
          <p className="-mt-2 text-sm text-gray-600">{t('isf.fixed')}</p>
        </>
      ) : (
        <>
          <AmountField
            id="plan-total"
            title={t('isf.total')}
            value={totalText}
            onChange={setTotalText}
            error={errors.contractTotalMinor}
          />

          <div className="grid grid-cols-2 gap-3">
            <AmountField
              id="plan-first"
              title={t('isf.first')}
              value={firstText}
              onChange={setFirstText}
              error={errors.firstInstallmentMinor}
            />
            <AmountField
              id="plan-regular"
              title={t('isf.regular')}
              value={regularText}
              onChange={setRegularText}
              error={errors.regularInstallmentMinor}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="plan-start" className={label}>
                {t('isf.start')}
              </label>
              <input
                id="plan-start"
                type="month"
                value={startMonth}
                onChange={(event) => setStartMonth(event.target.value)}
                aria-invalid={errors.startMonth ? true : undefined}
                className={input}
              />
              <FieldError message={errors.startMonth} />
            </div>
            {dueDayField}
          </div>
          <p aria-live="polite" className="-mt-2 min-h-5 text-sm text-gray-600">
            {preview ?? t('isf.lastHint')}
          </p>
        </>
      )}

      {errors.form && (
        <p role="alert" className="text-sm text-red-700">
          {errors.form}
        </p>
      )}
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
          {saving ? t('common.saving') : t(initial ? 'itm.saveChanges' : 'isf.save')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="rounded-xl border border-gray-300 bg-white px-4 py-3 text-base disabled:opacity-50"
        >
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}

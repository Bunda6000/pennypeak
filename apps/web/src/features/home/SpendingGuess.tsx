import type { TransactionResponse } from '@pennypeak/shared';
import { type FormEvent, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { ApiError } from '../../api/client';
import { announceDataChanged } from '../../api/dataChanged';
import { errorText } from '../../api/errorMessage';
import { formatDayMonth, localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { parseMinor } from '../spending/amount';

/** Asks for one rough number instead of a month of entries (ADR-073). */
function GuessSheet({ onClose }: { onClose: () => void }) {
  const { authedSend } = useAuth();
  const { t } = useT();
  const id = useId();
  const [amount, setAmount] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = localDay();

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const amountMinor = parseMinor(amount);
    if (!amountMinor) return setProblem(t('guess.invalid'));
    setBusy(true);
    setProblem(null);
    try {
      await authedSend<TransactionResponse>('PUT', '/transactions/estimate', {
        amountMinor,
        today,
      });
      announceDataChanged();
      onClose();
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.details.amountMinor
          ? t('guess.tooLow')
          : errorText(error, t, 'goals.problem'),
      );
      setBusy(false);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
      onClick={(event) => event.target === event.currentTarget && !busy && onClose()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        noValidate
        onSubmit={(event) => void save(event)}
        onKeyDown={(event) => event.key === 'Escape' && !busy && onClose()}
        className="max-h-full w-full max-w-md overflow-auto rounded-t-3xl border-t border-gray-200 bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))] text-gray-900 shadow-2xl"
      >
        <label
          id={`${id}-title`}
          htmlFor={`${id}-amount`}
          className="font-display block text-lg font-semibold"
        >
          {t('guess.title', { day: formatDayMonth(`${today.slice(0, 8)}01`) })}
        </label>
        <p id={`${id}-hint`} className="mt-1 text-sm text-gray-600">
          {t('guess.hint')}
        </p>
        <input
          id={`${id}-amount`}
          autoFocus
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          aria-describedby={`${id}-hint`}
          aria-invalid={problem ? true : undefined}
          className="mt-3 block w-full rounded-xl border border-gray-300 bg-white px-3 py-3 text-xl"
        />
        {problem && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {problem}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="mt-4 min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
        >
          {t(busy ? 'common.saving' : 'country.save')}
        </button>
        <div className="mt-1 flex items-center justify-between gap-2">
          <Link
            to="/bills/import"
            className="inline-flex min-h-12 items-center text-sm font-medium text-emerald-700"
          >
            {t('guess.bankFile')}
          </Link>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-12 px-2 text-sm font-medium text-gray-700"
          >
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/** "Tell us in one number": the button, and the sheet that it opens. */
export function SpendingGuessButton({ onGold = false }: { onGold?: boolean }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          onGold
            ? 'pp-on-hero mt-3 min-h-12 w-full rounded-xl px-4 font-semibold'
            : 'mt-3 min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-semibold text-white shadow-sm hover:bg-emerald-800'
        }
      >
        {t('guess.open')}
      </button>
      {open && <GuessSheet onClose={() => setOpen(false)} />}
    </>
  );
}

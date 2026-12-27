import type {
  SaveWeeklyCheckData,
  SaveWeeklyCheckResponse,
  WeeklyCheckResponse,
  WeeklyQuestion,
} from '@pennypeak/shared';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { announceDataChanged } from '../../api/dataChanged';
import { errorText } from '../../api/errorMessage';
import { formatDayMonth, localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { editableAmount, parseMinor } from '../spending/amount';

type Answers = Pick<SaveWeeklyCheckData, 'reason' | 'salaryArrived' | 'goalsInAccount'>;

interface Props {
  check: WeeklyCheckResponse;
  /** Correct the last check instead of making a new one. */
  change?: boolean;
  onClose: () => void;
  onSkip?: () => void;
}

const choice =
  'mt-2 min-h-12 w-full rounded-xl border border-gray-300 bg-white px-4 py-2 text-left font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-50';
const quietButton = 'min-h-12 w-full text-sm font-medium text-gray-700';

/** "How much is in your account now?", and at most one question when the answer does not fit. */
export function WeeklySheet({ check, change = false, onClose, onSkip }: Props) {
  const { authedSend } = useAuth();
  const { t } = useT();
  const id = useId();
  const [balance, setBalance] = useState(
    change && check.last ? editableAmount(check.last.balanceMinor) : '',
  );
  const [money, setMoney] = useState('');
  const [askMoney, setAskMoney] = useState(false);
  const [question, setQuestion] = useState<WeeklyQuestion | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(more: Answers = {}) {
    const balanceMinor = parseMinor(balance, true);
    if (balanceMinor === null) return setProblem(t('guess.invalid'));
    const all = { ...answers, ...more };
    setBusy(true);
    setProblem(null);
    try {
      const answer = await authedSend<SaveWeeklyCheckResponse>('PUT', '/weekly-check', {
        balanceMinor,
        today: localDay(),
        ...(change ? { change } : {}),
        ...all,
      });
      if (answer.status === 'ask') {
        setAnswers(all);
        setAskMoney(false);
        setQuestion(answer.question);
        setBusy(false);
        return;
      }
      announceDataChanged();
      onClose();
    } catch (error) {
      setProblem(errorText(error, t, 'goals.problem'));
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (question?.kind === 'more' && askMoney) {
      const amountMinor = parseMinor(money);
      if (!amountMinor || amountMinor < question.excessMinor) {
        return setProblem(t('week.moneyLow', { amount: formatMoney(question.excessMinor) }));
      }
      return void send({ reason: { kind: 'money', amountMinor } });
    }
    if (!question) void send();
  }

  const retype = () => {
    setQuestion(null);
    setAnswers({});
    setAskMoney(false);
    setProblem(null);
  };

  const field = (value: string, onChange: (value: string) => void, name: string) => (
    <input
      key={name}
      id={`${id}-${name}`}
      autoFocus
      inputMode="decimal"
      autoComplete="off"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-labelledby={`${id}-title`}
      aria-invalid={problem ? true : undefined}
      className="mt-3 block w-full rounded-xl border border-gray-300 bg-white px-3 py-3 text-xl"
    />
  );
  const option = (label: string, answer: Answers) => (
    <button
      key={label}
      type="button"
      disabled={busy}
      onClick={() => void send(answer)}
      className={choice}
    >
      {label}
    </button>
  );
  const done = (
    <button
      type="submit"
      disabled={busy}
      className="mt-4 min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
    >
      {t(busy ? 'common.saving' : 'week.done')}
    </button>
  );

  let title: string;
  let hint: string;
  let body: ReactNode;
  if (question?.kind === 'more' && askMoney) {
    title = t('week.moneyTitle');
    hint = t('week.moneyHint', { amount: formatMoney(question.excessMinor) });
    body = (
      <>
        {field(money, setMoney, 'money')}
        {done}
      </>
    );
  } else if (question?.kind === 'more') {
    title = t('week.more', { amount: formatMoney(question.excessMinor) });
    hint = t('week.what');
    body = (
      <>
        <button type="button" disabled={busy} onClick={() => setAskMoney(true)} className={choice}>
          {t('week.money')}
        </button>
        {question.early &&
          option(t('week.early', { name: question.early.name }), { reason: { kind: 'early' } })}
        {question.bills.map((bill) =>
          option(t('week.bill', { name: bill.name, amount: formatMoney(bill.amountMinor) }), {
            reason: { kind: 'bill', id: bill.id },
          }),
        )}
        <button type="button" disabled={busy} onClick={retype} className={choice}>
          {t('week.typo')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void send({ reason: { kind: 'unknown' } })}
          className={quietButton}
        >
          {t('week.dontKnow')}
        </button>
      </>
    );
  } else if (question?.kind === 'salary') {
    title = t('week.salary', { name: question.name });
    hint = t('week.salaryHint', { amount: formatMoney(question.amountMinor) });
    body = (
      <>
        {option(t('week.notYet'), { salaryArrived: false })}
        {option(t('week.arrived'), { salaryArrived: true })}
        <button type="button" disabled={busy} onClick={retype} className={choice}>
          {t('week.typo')}
        </button>
      </>
    );
  } else if (question?.kind === 'goals') {
    title = t('week.goals', { amount: formatMoney(question.amountMinor) });
    hint = t('week.goalsHint');
    body = (
      <>
        {option(t('week.goalsStay'), { goalsInAccount: true })}
        {option(t('week.goalsMoved'), { goalsInAccount: false })}
      </>
    );
  } else {
    title = t('week.title');
    hint =
      check.active && check.last && !change
        ? t('week.last', {
            day: formatDayMonth(check.last.day),
            amount: formatMoney(check.last.balanceMinor),
          })
        : t('week.account');
    body = (
      <>
        {field(balance, setBalance, 'balance')}
        {done}
        <button type="button" disabled={busy} onClick={onSkip ?? onClose} className={quietButton}>
          {t(onSkip ? 'week.skip' : 'common.cancel')}
        </button>
      </>
    );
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
        aria-describedby={`${id}-hint`}
        noValidate
        onSubmit={submit}
        onKeyDown={(event) => event.key === 'Escape' && !busy && onClose()}
        className="max-h-full w-full max-w-md overflow-auto rounded-t-3xl border-t border-gray-200 bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))] text-gray-900 shadow-2xl"
      >
        <h2 id={`${id}-title`} className="font-display text-lg font-semibold">
          {title}
        </h2>
        <p id={`${id}-hint`} className="mt-1 text-sm text-gray-600">
          {hint}
        </p>
        {body}
        {problem && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {problem}
          </p>
        )}
      </form>
    </div>,
    document.body,
  );
}

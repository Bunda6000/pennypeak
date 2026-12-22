import type { BalanceCheckInResponse, BalanceCheckInStatusResponse } from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { errorText } from '../../api/errorMessage';
import { useT } from '../../i18n/translate';
import { useEffect, useState, type FormEvent } from 'react';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { editableAmount, parseAmount } from '../spending/amount';
import { localDay } from '../../format';
import { formatMonth, lastDayOfMonth } from '../spending/months';

interface Props {
  /** The month shown on the dashboard, "YYYY-MM". Render with `key={month}` so a new month starts fresh. */
  month: string;
}

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: BalanceCheckInStatusResponse };

/** Reads a typed balance as hundredths; a leading minus is allowed (an overdraft). */
function parseBalance(text: string): { value: number } | { message: string } | null {
  const trimmed = text.trim();
  const negative = trimmed.startsWith('-');
  const parsed = parseAmount(negative ? trimmed.slice(1) : trimmed);
  if (parsed.status === 'empty') return null;
  if (parsed.status === 'invalid') return { message: parsed.message };
  return { value: negative ? -parsed.value : parsed.value };
}

/** True from two days before the month's last day on. */
export function monthIsEnding(month: string, today = localDay()): boolean {
  if (month !== today.slice(0, 7)) return month < today;
  return Number(lastDayOfMonth(month).slice(8)) - Number(today.slice(8)) <= 2;
}

/** NM-31: type the real balance of the main account; the app says how much money it cannot explain. */
export function BalanceCheckInPanel({ month }: Props) {
  const { authedGet, authedSend } = useAuth();
  const { t } = useT();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState('');
  const [opening, setOpening] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    authedGet<BalanceCheckInStatusResponse>(`/balance-check-ins?month=${month}`)
      .then((data) => active && setLoad({ status: 'ready', data }))
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, month, attempt]);

  if (load.status === 'loading') return null;

  if (load.status === 'error') {
    return (
      <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
        <LoadErrorText message="bal.loadError" />{' '}
        <button
          type="button"
          onClick={() => {
            setLoad({ status: 'loading' });
            setAttempt((n) => n + 1);
          }}
          className="ml-1 inline-flex min-h-10 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          {t('home.tryAgain')}
        </button>
      </p>
    );
  }

  const { checkIn, needsOpening } = load.data;
  const showForm = (checkIn === null && expanded) || editing;
  // With a saved first check-in the opening balance is already known; only a new one asks for it.
  const askOpening = needsOpening;

  // Before the last days there is no end balance to compare with, so it stays out of the way.
  if (checkIn === null && !monthIsEnding(month)) return null;

  if (checkIn === null && !expanded) {
    return (
      <section
        aria-label={t('bal.aria')}
        className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-3 text-sm shadow-sm"
      >
        <h3 className="font-medium text-gray-900">
          {t('bal.title', { month: formatMonth(month) })}
        </h3>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="min-h-11 rounded-xl border border-emerald-700 px-3 py-1.5 font-medium text-emerald-700 hover:bg-emerald-50"
        >
          {t('bal.open')}
        </button>
      </section>
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const close = parseBalance(closing);
    if (close === null) return setProblem(t('bal.enterClose'));
    if ('message' in close) return setProblem(close.message);
    const body: { closingBalanceMinor: number; openingBalanceMinor?: number } = {
      closingBalanceMinor: close.value,
    };
    if (askOpening) {
      const open = parseBalance(opening);
      if (open === null) return setProblem(t('bal.enterOpen'));
      if ('message' in open) return setProblem(open.message);
      body.openingBalanceMinor = open.value;
    }
    setSaving(true);
    setProblem(null);
    try {
      const saved = await authedSend<BalanceCheckInResponse>(
        'PUT',
        `/balance-check-ins/${month}`,
        body,
      );
      setLoad({ status: 'ready', data: { month, checkIn: saved, needsOpening: false } });
      setEditing(false);
    } catch (error) {
      setProblem(errorText(error, t, 'goals.problem'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-label={t('bal.aria')}
      className={`mt-4 rounded-2xl border border-gray-200 bg-white shadow-sm p-4 text-sm ${
        checkIn?.alert ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-white'
      }`}
    >
      <h3 className="font-medium text-gray-900">{t('bal.title', { month: formatMonth(month) })}</h3>

      {checkIn && (
        <div className="mt-2 space-y-1 text-gray-700">
          <p role={checkIn.alert ? 'alert' : undefined} className="font-medium">
            {checkIn.untrackedMinor > 0
              ? t('bal.unrecorded', { amount: formatMoney(checkIn.untrackedMinor) })
              : checkIn.untrackedMinor < 0
                ? t('bal.more', { amount: formatMoney(-checkIn.untrackedMinor) })
                : t('bal.match')}
            {checkIn.alert && t('bal.alert')}
          </p>
          <p>
            {t('bal.expected', {
              expected: formatMoney(checkIn.expectedMinor),
              opening: formatMoney(checkIn.openingMinor),
              income: formatMoney(checkIn.incomeMinor),
              expenses: formatMoney(checkIn.expensesMinor),
              closing: formatMoney(checkIn.closingMinor),
            })}
          </p>
          {!editing && (
            <button
              type="button"
              onClick={() => {
                setClosing(editableAmount(checkIn.closingMinor));
                setEditing(true);
              }}
              className="ml-1 inline-flex min-h-10 items-center rounded-xl border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              {t('bal.change')}
            </button>
          )}
        </div>
      )}

      {showForm && (
        <form onSubmit={save} className="mt-2 space-y-2" noValidate>
          {!checkIn && <p className="text-gray-600">{t('bal.intro')}</p>}
          {askOpening && (
            <label className="block">
              <span className="text-gray-700">{t('bal.opening')}</span>
              <input
                inputMode="decimal"
                value={opening}
                onChange={(e) => setOpening(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
              />
            </label>
          )}
          <label className="block">
            <span className="text-gray-700">{t('bal.closing')}</span>
            <input
              inputMode="decimal"
              value={closing}
              onChange={(e) => setClosing(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
            />
          </label>
          {problem && (
            <p role="alert" className="text-red-700">
              {problem}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 rounded-xl bg-emerald-700 shadow-sm hover:bg-emerald-800 px-3 py-1.5 text-white disabled:opacity-60"
            >
              {saving ? t('common.saving') : t('bal.check')}
            </button>
            {editing && (
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setProblem(null);
                }}
                className="rounded-xl border border-gray-300 bg-white px-3 py-1.5"
              >
                {t('common.cancel')}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

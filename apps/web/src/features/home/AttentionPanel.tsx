import type { BillResponse, BillsInboxResponse } from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { useDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
import { useT } from '../../i18n/translate';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { localDay } from '../../format';
import { useAuth } from '../auth/AuthContext';
import { describeLate, formatDueDate } from '../obligations/obligationText';
import { PayTick } from '../obligations/PayTick';
import { useInstantPay } from '../obligations/useInstantPay';
import { needsAttention } from './attention';
import { formatMoney } from '../../money';

/** Rows shown before the rest collapse into one "N more" line that opens the Bills screen. */
const MAX_ROWS = 3;

interface AttentionPanelProps {
  /** Called after a bill was paid here, so the numbers on the page can refresh. */
  onPaid: () => void;
}

type Load =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; bills: BillResponse[] };

const OVERDUE = '/bills/inbox?tab=overdue';
const DUE = '/bills/inbox?tab=due';

/** What was here last time, so the panel is there at once while it checks again. */
function remembered(today: string): Load {
  const overdue = lastAnswer<BillsInboxResponse>(OVERDUE);
  const due = lastAnswer<BillsInboxResponse>(DUE);
  return overdue && due
    ? { status: 'ready', bills: needsAttention(overdue.bills, due.bills, today) }
    : { status: 'loading' };
}

/** NM-30: overdue bills and bills due within a week, each paid with one tap. */
export function AttentionPanel({ onPaid }: AttentionPanelProps) {
  const { authedGet, authedSend } = useAuth();
  const { t } = useT();
  const today = localDay();
  const [load, setLoad] = useState<Load>(() => remembered(today));
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useDataChanged(reload);
  const { states, problem, pay } = useInstantPay({ onPaid, onSettled: reload });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // Catch up first, so a bill that came due since the Bills screen was last opened is here too.
        await authedSend('POST', '/bills/sync', {});
        const [overdue, due] = await Promise.all([
          authedGet<BillsInboxResponse>(OVERDUE),
          authedGet<BillsInboxResponse>(DUE),
        ]);
        if (active)
          setLoad({ status: 'ready', bills: needsAttention(overdue.bills, due.bills, today) });
      } catch {
        if (active) setLoad({ status: 'error' });
      }
    })();
    return () => {
      active = false;
    };
  }, [authedGet, authedSend, attempt, today]);

  if (load.status === 'loading') return null;

  if (load.status === 'error') {
    return (
      <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
        <LoadErrorText message="att.loadError" />{' '}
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

  if (load.bills.length === 0) {
    return (
      <section
        aria-label={t('att.title')}
        className="mt-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
      >
        <h2 className="font-display text-base font-semibold">{t('att.title')}</h2>
        <p className="mt-2 font-medium text-emerald-700">{t('att.caught')}</p>
        <p className="text-sm text-gray-600">{t('att.caughtText')}</p>
      </section>
    );
  }

  const shown = load.bills.slice(0, MAX_ROWS);
  const rest = load.bills.slice(MAX_ROWS);
  const restTotal = rest.reduce((sum, bill) => sum + bill.amountMinor, 0);

  return (
    <section
      aria-label={t('att.title')}
      className="mt-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-base font-semibold">{t('att.title')}</h2>
        <Link
          to="/bills"
          className="-my-2 inline-flex min-h-12 items-center px-2 text-sm font-medium text-emerald-700"
        >
          {t('att.all')}
        </Link>
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {problem}
        </p>
      )}
      <ul className="mt-2 divide-y divide-gray-100">
        {shown.map((bill) => {
          const late = bill.status === 'overdue' ? describeLate(bill.dueDate, today) : '';
          const dueToday = !late && bill.dueDate === today;
          return (
            <li
              key={bill.id}
              className={`flex items-center gap-3 py-2 ${states.get(bill.id) === 'leaving' ? 'pp-leaving' : ''}`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{bill.obligationName}</p>
                <p className="text-xs text-gray-600">
                  <span
                    className={`mr-1.5 inline-block rounded-full px-2 py-0.5 font-medium ${
                      late ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {late ||
                      (dueToday
                        ? t('att.badgeToday')
                        : t('att.badgeDue', { day: formatDueDate(bill) }))}
                  </span>
                  {late && t('att.wasDue', { day: formatDueDate(bill) }) + ' · '}
                  {formatMoney(bill.amountMinor)}
                </p>
              </div>
              <PayTick
                name={bill.obligationName}
                paid={states.has(bill.id)}
                onPay={() => void pay(bill)}
              />
            </li>
          );
        })}
      </ul>
      {rest.length > 0 && (
        <Link
          to="/bills"
          className="mt-1 flex min-h-12 items-center rounded-xl bg-gray-50 px-3 text-sm font-medium text-gray-700 hover:bg-gray-100"
        >
          {t('att.more', {
            n: rest.length,
            amount: formatMoney(restTotal),
          })}
        </Link>
      )}
    </section>
  );
}

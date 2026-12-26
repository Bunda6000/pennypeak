import { dateFormat } from '../../i18n/dates';
import {
  type BillResponse,
  type BillsInboxResponse,
  type BillsResponse,
  MAX_BULK_PAY,
} from '@pennypeak/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import { useDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
import { LoadErrorText } from '../../components/LoadErrorText';
import { Tabs } from '../../components/Tabs';
import { localDay } from '../../format';
import { localeOf } from '../../i18n/language';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { InboxBanner } from '../inbox/InboxBanner';
import { ordinal } from '../income/incomeText';
import { formatMonth, shiftMonth } from '../spending/months';
import { TransactionsPage } from '../spending/TransactionsPage';
import type { BillDetailsValues } from './BillDetailsForm';
import type { PaymentValues } from './BillPayForm';
import { BillsList } from './BillsList';
import { BulkPayBar } from './BulkPayBar';
import { ObligationsPage } from './ObligationsPage';
import { useInstantPay } from './useInstantPay';

type Section = 'pay' | 'spent' | 'recurring';

const TABS: readonly { id: Section; label: MessageKey }[] = [
  { id: 'pay', label: 'bills.metric.toPay' },
  { id: 'spent', label: 'bills.tab.spent' },
  { id: 'recurring', label: 'bills.tab.recurring' },
];

/** Addresses from before there were three tabs still open the right one. */
const SECTION_OF: Record<string, Section> = {
  pay: 'pay',
  due: 'pay',
  overdue: 'pay',
  spent: 'spent',
  paid: 'spent',
  expenses: 'spent',
  recurring: 'recurring',
};

/** Late bills shown before the rest fold into one line. */
const LATE_SHOWN = 3;

interface Bills {
  month: string;
  /** Unpaid and late, whatever month they belong to; oldest first. */
  late: BillResponse[];
  /** Unpaid and due in the chosen month, not late. */
  due: BillResponse[];
}

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; bills: Bills };

const latePath = (today: string) => `/bills/inbox?tab=overdue&asOf=${today}`;
const monthPath = (month: string, today: string) => `/bills?month=${month}&asOf=${today}`;

const toBills = (month: string, late: BillsInboxResponse, inMonth: BillsResponse): Bills => ({
  month,
  late: late.bills,
  due: inMonth.bills
    .filter((bill) => bill.status === 'due')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
});

function remembered(month: string, today: string): Load | null {
  const late = lastAnswer<BillsInboxResponse>(latePath(today));
  const inMonth = lastAnswer<BillsResponse>(monthPath(month, today));
  return late && inMonth && { status: 'ready', bills: toBills(month, late, inMonth) };
}

const isMonth = (value: string | null): value is string =>
  value !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** Bills in three tabs: what to pay, what was spent (paid bills included), and what repeats. */
export function BillsPage() {
  const { mode } = useAuth();
  const { t, language } = useT();
  const today = localDay();
  const [params, setParams] = useSearchParams();
  const section = SECTION_OF[params.get('tab') ?? ''] ?? 'pay';
  const asked = params.get('month');
  const month = isMonth(asked) ? asked : today.slice(0, 7);
  const [came, setCame] = useState<'left' | 'right' | null>(null);
  const order = (id: Section) => TABS.findIndex((tab) => tab.id === id);

  return (
    <section className="mx-auto max-w-md p-4 md:max-w-3xl md:p-6 lg:max-w-4xl">
      <h1 className="font-display text-xl font-bold sm:text-2xl">{t('bills.title')}</h1>
      <p className="mt-1 text-sm text-gray-600">
        {dateFormat(localeOf(language), {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(`${today}T00:00:00Z`))}
        {' · '}
        {t('bills.todayIs', { day: ordinal(Number(today.slice(8)), language) })}
      </p>

      <Tabs
        id="bills"
        label={t('bills.title')}
        tabs={TABS.map(({ id, label }) => ({ id, label: t(label) }))}
        active={section}
        onChange={(next) => {
          if (next === section) return;
          setCame(order(next) > order(section) ? 'right' : 'left');
          setParams(next === 'pay' ? { tab: next, month } : { tab: next }, { replace: true });
        }}
      />

      <div
        key={section}
        id="bills-panel"
        role="tabpanel"
        aria-labelledby={`bills-tab-${section}`}
        className={came ? `pp-wipe-${came}` : ''}
      >
        {section === 'pay' && (
          <ToPay
            month={month}
            today={today}
            showInbox={mode !== 'device'}
            onMonth={(next) => setParams({ tab: 'pay', month: next }, { replace: true })}
          />
        )}
        {section === 'spent' && <TransactionsPage embedded />}
        {section === 'recurring' && <ObligationsPage embedded />}
      </div>
    </section>
  );
}

interface ToPayProps {
  month: string;
  today: string;
  showInbox: boolean;
  onMonth: (month: string) => void;
}

/**
 * Late bills first, then the month's. Opening it first catches up (creates every bill that should
 * exist, so a month you skipped still shows its unpaid bills as late).
 */
function ToPay({ month, today, showInbox, onMonth }: ToPayProps) {
  const { authedGet, authedSend } = useAuth();
  const { t } = useT();
  const [load, setLoad] = useState<Load>(() => remembered(month, today) ?? { status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [rowOpen, setRowOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [allLate, setAllLate] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const caughtUp = useRef(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!caughtUp.current) {
        await authedSend('POST', '/bills/sync', {});
        caughtUp.current = true;
      }
      const [late, inMonth] = await Promise.all([
        authedGet<BillsInboxResponse>(latePath(today)),
        authedGet<BillsResponse>(monthPath(month, today)),
      ]);
      return toBills(month, late, inMonth);
    })()
      .then((bills) => active && setLoad({ status: 'ready', bills }))
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, authedSend, month, today, attempt]);

  /** Shows the current list again after a change; whatever was picked or open is closed. */
  const reload = useCallback(() => {
    setSelected(new Set());
    setSelecting(false);
    setRowOpen(false);
    setBulkOpen(false);
    setAttempt((n) => n + 1);
  }, []);
  useDataChanged(reload);

  /** When the bill is gone or already changed (on another device) the list is shown with a note. */
  const changedElsewhere = useCallback(
    (error: unknown): boolean => {
      const stale =
        error instanceof ApiError && (error.code === 'CONFLICT' || error.code === 'NOT_FOUND');
      if (stale) {
        setNotice(`${error.message} ${t('bills.upToDate')}`);
        reload();
      }
      return stale;
    },
    [reload, t],
  );
  const { states, problem, pay } = useInstantPay({ onSettled: reload, onError: changedElsewhere });

  /** Runs a change from a form, which shows any error that is not about a stale list. */
  async function change(action: () => Promise<unknown>) {
    setNotice(null);
    try {
      await action();
    } catch (error) {
      if (changedElsewhere(error)) return;
      throw error;
    }
    reload();
  }

  function goTo(next: string) {
    setNotice(null);
    setSelected(new Set());
    // The month on the screen stays until the next one is here.
    setLoad(
      (now) => remembered(next, today) ?? (now.status === 'ready' ? now : { status: 'loading' }),
    );
    onMonth(next);
  }

  const bills = load.status === 'ready' ? load.bills : null;
  const waiting = bills !== null && bills.month !== month;
  const late = bills?.late ?? [];
  const due = bills?.due ?? [];
  const all = [...late, ...due];
  const lateShown = allLate || selecting ? late : late.slice(0, LATE_SHOWN);
  const chosen = all.filter((bill) => selected.has(bill.id));
  const total = all.reduce((sum, bill) => sum + bill.amountMinor, 0);

  const list = {
    today,
    states,
    selecting,
    selected,
    locked: rowOpen || bulkOpen,
    onSelect: (id: string, value: boolean) =>
      setSelected((current) => {
        const next = new Set(current);
        if (value) next.add(id);
        else next.delete(id);
        return next;
      }),
    onOpen: setRowOpen,
    onPay: (bill: BillResponse) => {
      setNotice(null);
      return pay(bill);
    },
    onPayWith: (id: string, values: PaymentValues) =>
      change(() => authedSend('POST', `/bills/${id}/pay`, values)),
    onSaveDetails: (id: string, values: BillDetailsValues) =>
      change(() => authedSend('PATCH', `/bills/${id}`, values)),
    onDelete: (bill: BillResponse) =>
      change(() => authedSend('DELETE', `/obligations/${bill.obligationId}`)),
  };
  const step = 'min-h-12 min-w-12 rounded-xl text-lg hover:bg-gray-50';
  const text = 'min-h-12 rounded-xl px-2 text-sm font-medium text-emerald-700 disabled:opacity-40';

  return (
    <>
      {showInbox && <InboxBanner />}

      <div className="mt-3 flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-1 shadow-sm">
        <button
          type="button"
          aria-label={t('home.prevMonth')}
          onClick={() => goTo(shiftMonth(month, -1))}
          className={step}
        >
          ‹
        </button>
        <p aria-live="polite" className="font-display font-semibold">
          {formatMonth(month)}
        </p>
        <button
          type="button"
          aria-label={t('home.nextMonth')}
          onClick={() => goTo(shiftMonth(month, 1))}
          className={step}
        >
          ›
        </button>
      </div>

      {notice && (
        <p role="status" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {notice}
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {problem}
        </p>
      )}

      {load.status === 'loading' && (
        <p className="mt-6 text-gray-600" role="status">
          {t('home.loading')}
        </p>
      )}
      {load.status === 'error' && (
        <div role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          <p>
            <LoadErrorText message="bills.loadError" />
          </p>
          <button
            type="button"
            onClick={() => {
              setLoad({ status: 'loading' });
              reload();
            }}
            className="mt-2 min-h-12 rounded-xl border border-red-300 px-4 hover:bg-red-100"
          >
            {t('home.tryAgain')}
          </button>
        </div>
      )}

      {bills && all.length === 0 && (
        <p className="mt-6 text-sm text-gray-600">{t('bills.empty.due')}</p>
      )}

      {bills && all.length > 0 && (
        <div aria-busy={waiting} className={`transition-opacity ${waiting ? 'opacity-50' : ''}`}>
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-sm text-gray-600">
              {t('bills.total')}{' '}
              <span className="font-display text-lg font-semibold text-gray-900">
                {formatMoney(total)}
              </span>
            </p>
            {all.length > 1 && (
              <div className="flex gap-1">
                {selecting && (
                  <button
                    type="button"
                    disabled={rowOpen || bulkOpen}
                    onClick={() =>
                      setSelected(new Set(all.slice(0, MAX_BULK_PAY).map((bill) => bill.id)))
                    }
                    className={text}
                  >
                    {t('bills.selectAll')}
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={selecting}
                  disabled={rowOpen || bulkOpen}
                  onClick={() => {
                    setSelecting(!selecting);
                    setSelected(new Set());
                  }}
                  className={text}
                >
                  {t(selecting ? 'common.cancel' : 'bills.selectSeveral')}
                </button>
              </div>
            )}
          </div>

          {chosen.length > 0 && (
            <BulkPayBar
              count={chosen.length}
              totalMinor={chosen.reduce((sum, bill) => sum + bill.amountMinor, 0)}
              disabled={rowOpen}
              onPay={(paidOn) =>
                change(() => authedSend('POST', '/bills/pay', { billIds: [...selected], paidOn }))
              }
              onOpen={setBulkOpen}
            />
          )}

          {late.length > 0 && (
            <>
              <h2 className="mt-3 text-sm font-semibold text-red-700">
                {t('bills.lateTitle', { n: late.length })}
              </h2>
              <BillsList {...list} label={t('bills.tab.overdue')} bills={lateShown} />
              {lateShown.length < late.length && (
                <button type="button" onClick={() => setAllLate(true)} className={text}>
                  {t('bills.showAllLate', { n: late.length })}
                </button>
              )}
            </>
          )}
          {due.length > 0 && (
            <>
              {late.length > 0 && (
                <h2 className="mt-4 text-sm font-semibold text-gray-700">{t('bills.tab.due')}</h2>
              )}
              <BillsList {...list} label={t('bills.tab.due')} bills={due} />
            </>
          )}
        </div>
      )}
    </>
  );
}

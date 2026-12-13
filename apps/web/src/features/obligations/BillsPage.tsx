import {
  type BillResponse,
  type BillsInboxResponse,
  type BillsResponse,
  type BillStatus,
  MAX_BULK_PAY,
} from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import { localDay } from '../../format';
import { formatMoney } from '../../money';
import { formatMonth, shiftMonth } from '../spending/months';
import type { MessageKey } from '../../i18n/messages';
import { localeOf } from '../../i18n/language';
import { ordinal } from '../income/incomeText';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import type { BillDetailsValues } from './BillDetailsForm';
import type { PaymentValues } from './BillPayForm';
import { BillsList } from './BillsList';
import { BulkPayBar } from './BulkPayBar';
import { ObligationsPage } from './ObligationsPage';
import { TransactionsPage } from '../spending/TransactionsPage';
import { AddMenu } from './AddMenu';
import { InboxBanner } from '../inbox/InboxBanner';

type Load =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; inbox: BillsInboxResponse };

type Section = BillStatus | 'expenses' | 'recurring';

const TABS: ReadonlyArray<{ id: Section; label: MessageKey }> = [
  { id: 'due', label: 'bills.tab.due' },
  { id: 'overdue', label: 'bills.tab.overdue' },
  { id: 'paid', label: 'bills.tab.paid' },
  { id: 'expenses', label: 'bills.tab.expenses' },
  { id: 'recurring', label: 'bills.tab.recurring' },
];

const SECTIONS: readonly Section[] = ['due', 'overdue', 'paid', 'expenses', 'recurring'];

const EMPTY: Record<BillStatus, MessageKey> = {
  due: 'bills.empty.due',
  overdue: 'bills.empty.overdue',
  paid: 'bills.empty.paid',
};

/**
 * The bills inbox: Due, Overdue and Paid. Opening it first catches up (creates every bill that
 * should exist, so a month you skipped still shows its unpaid bills as overdue), then shows a tab.
 */
export function BillsPage() {
  const { authedGet, authedSend, mode } = useAuth();
  const { t, language } = useT();
  const today = localDay();
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab');
  const section: Section = SECTIONS.find((id) => id === asked) ?? 'due';
  const listed = section === 'expenses' || section === 'recurring';
  // The inbox keeps showing its last list while expenses or recurring bills are open.
  const [lastStatus, setLastStatus] = useState<BillStatus>('due');
  const tab: BillStatus = listed ? lastStatus : section;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month') ?? '')
    ? params.get('month')!
    : today.slice(0, 7);
  const [monthBills, setMonthBills] = useState<BillResponse[] | null>(null);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [counts, setCounts] = useState<Record<BillStatus, number> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [rowOpen, setRowOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const caughtUp = useRef(false);

  useEffect(() => {
    if (listed) return;
    let active = true;
    (async () => {
      if (!caughtUp.current) {
        await authedSend('POST', '/bills/sync', {});
        caughtUp.current = true;
      }
      // Overdue bills are late whatever month they belong to; Due and Paid are for the chosen month.
      const [inbox, inMonth] = await Promise.all([
        authedGet<BillsInboxResponse>(
          `/bills/inbox?tab=${tab === 'overdue' ? 'overdue' : 'due'}&asOf=${today}`,
        ),
        authedGet<BillsResponse>(`/bills?month=${month}&asOf=${today}`),
      ]);
      return { inbox, inMonth };
    })()
      .then(({ inbox, inMonth }) => {
        if (!active) return;
        setLoad({ status: 'ready', inbox });
        setMonthBills(inMonth.bills);
        setCounts({
          due: inMonth.bills.filter((b) => b.status === 'due').length,
          overdue: inbox.counts.overdue,
          paid: inMonth.bills.filter((b) => b.status === 'paid').length,
        });
      })
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, authedSend, tab, month, today, attempt, listed]);

  /** Shows the current list again after a change; whatever was open is closed. */
  const reload = useCallback(() => {
    setSelected(new Set());
    setRowOpen(false);
    setBulkOpen(false);
    setAttempt((n) => n + 1);
  }, []);

  function goToMonth(next: string) {
    setNotice(null);
    setSelected(new Set());
    setLoad({ status: 'loading' });
    setParams({ tab: section, month: next }, { replace: true });
  }

  function chooseTab(next: Section) {
    if (next === section) return;
    setNotice(null);
    setSelected(new Set());
    setRowOpen(false);
    setBulkOpen(false);
    if (next !== 'expenses' && next !== 'recurring') {
      setLastStatus(next);
      if (next !== tab) setLoad({ status: 'loading' });
    }
    setParams(next === 'expenses' || next === 'recurring' ? { tab: next } : { tab: next, month }, {
      replace: true,
    });
  }

  /**
   * Runs a change. When the bill is gone or already changed (on another device) the list is shown
   * again with a note; any other error goes back to the form, which shows it.
   */
  async function change(action: () => Promise<unknown>) {
    setNotice(null);
    try {
      await action();
    } catch (error) {
      if (error instanceof ApiError && (error.code === 'CONFLICT' || error.code === 'NOT_FOUND')) {
        setNotice(`${error.message} ${t('bills.upToDate')}`);
        reload();
        return;
      }
      throw error;
    }
    reload();
  }

  const pay = (id: string, values: PaymentValues) =>
    change(() => authedSend('POST', `/bills/${id}/pay`, values));
  const saveDetails = (id: string, values: BillDetailsValues) =>
    change(() => authedSend('PATCH', `/bills/${id}`, values));
  const undo = (id: string) => change(() => authedSend('POST', `/bills/${id}/undo-payment`, {}));
  const payMany = (paidOn: string) =>
    change(() => authedSend('POST', '/bills/pay', { billIds: [...selected], paidOn }));

  const bills: BillResponse[] =
    load.status !== 'ready' || !monthBills
      ? []
      : tab === 'overdue'
        ? load.inbox.bills
        : monthBills
            .filter((bill) => bill.status === tab)
            .sort((a, b) =>
              tab === 'paid'
                ? (b.paidOn ?? '').localeCompare(a.paidOn ?? '')
                : a.dueDate.localeCompare(b.dueDate),
            );
  const sumOf = (status: BillStatus) =>
    (monthBills ?? []).filter((b) => b.status === status).reduce((s, b) => s + b.amountMinor, 0);
  const unpaidTab = tab !== 'paid';
  const chosen = bills.filter((bill) => selected.has(bill.id));
  const chosenTotal = chosen.reduce((sum, bill) => sum + bill.amountMinor, 0);
  const allChosen = bills.length > 0 && chosen.length === Math.min(bills.length, MAX_BULK_PAY);

  function select(id: string, value: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <section className="mx-auto max-w-md p-4 md:p-6 md:max-w-3xl lg:max-w-6xl">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold sm:text-2xl">{t('bills.title')}</h1>
          <p className="mt-1 text-sm text-gray-600">
            {new Intl.DateTimeFormat(localeOf(language), {
              month: 'long',
              year: 'numeric',
              timeZone: 'UTC',
            }).format(new Date(`${today}T00:00:00Z`))}
            {' · '}
            {t('bills.todayIs', { day: ordinal(Number(today.slice(8)), language) })}
          </p>
        </div>
        <AddMenu />
      </div>

      {!listed && mode !== 'device' && <InboxBanner />}

      {!listed && (
        <div className="mt-4 flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-2 py-1 shadow-sm">
          <button
            type="button"
            aria-label={t('home.prevMonth')}
            onClick={() => goToMonth(shiftMonth(month, -1))}
            className="min-h-11 min-w-11 rounded-xl text-lg hover:bg-gray-50"
          >
            ‹
          </button>
          <p className="font-display font-semibold">{formatMonth(month)}</p>
          <button
            type="button"
            aria-label={t('home.nextMonth')}
            onClick={() => goToMonth(shiftMonth(month, 1))}
            className="min-h-11 min-w-11 rounded-xl text-lg hover:bg-gray-50"
          >
            ›
          </button>
        </div>
      )}

      {!listed && tab !== 'overdue' && load.status === 'ready' && (
        <dl className="mt-3 grid grid-cols-2 gap-3">
          {(
            [
              ['due', 'bills.metric.toPay'],
              ['paid', 'bills.metric.paid'],
            ] as const
          ).map(([status, label]) => (
            <div key={status} className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
              <dt className="text-xs uppercase tracking-wide text-gray-600">{t(label)}</dt>
              <dd className="mt-1 font-display text-lg font-semibold">
                {formatMoney(sumOf(status))}
              </dd>
              <dd className="text-xs text-gray-600">
                {t('bills.metric.bills', { n: counts?.[status] ?? 0 })}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div>
        <div>
          <div
            role="tablist"
            aria-label={t('bills.title')}
            className="mt-4 grid grid-cols-5 gap-1 rounded-xl bg-gray-100 p-1"
          >
            {TABS.map(({ id, label }) => {
              const count = id === 'expenses' || id === 'recurring' ? undefined : counts?.[id];
              const alarming = id === 'overdue' && (count ?? 0) > 0;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`bills-tab-${id}`}
                  aria-selected={section === id}
                  aria-controls="bills-panel"
                  onClick={() => chooseTab(id)}
                  className={`rounded-lg px-1 py-2 text-xs font-medium sm:text-sm ${
                    section === id ? 'bg-white shadow-sm' : 'text-gray-600'
                  } ${alarming ? 'text-red-700' : ''}`}
                >
                  {t(label)}
                  {count !== undefined ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>

          {section === 'expenses' && (
            <div
              id="bills-panel"
              role="tabpanel"
              aria-labelledby="bills-tab-expenses"
              className="mt-2"
            >
              <TransactionsPage embedded />
            </div>
          )}
          {section === 'recurring' && (
            <div id="bills-panel" role="tabpanel" aria-labelledby="bills-tab-recurring">
              <ObligationsPage embedded />
            </div>
          )}

          <div
            id={listed ? 'bills-inbox' : 'bills-panel'}
            role="tabpanel"
            aria-labelledby={`bills-tab-${tab}`}
            hidden={listed}
          >
            {notice && (
              <p role="status" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                {notice}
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
                  className="mt-2 rounded-xl border border-red-300 px-3 py-1.5 hover:bg-red-100"
                >
                  {t('home.tryAgain')}
                </button>
              </div>
            )}

            {load.status === 'ready' && bills.length === 0 && (
              <p className="mt-6 text-sm text-gray-600">{t(EMPTY[tab])}</p>
            )}

            {load.status === 'ready' && bills.length > 0 && (
              <>
                {unpaidTab && bills.length > 1 && (
                  <label className="mt-4 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={allChosen}
                      disabled={rowOpen || bulkOpen}
                      onChange={(event) =>
                        setSelected(
                          event.target.checked
                            ? new Set(bills.slice(0, MAX_BULK_PAY).map((bill) => bill.id))
                            : new Set(),
                        )
                      }
                      className="size-4"
                    />
                    {t('bills.selectAll')}
                  </label>
                )}

                {unpaidTab && chosen.length > 0 && (
                  <BulkPayBar
                    count={chosen.length}
                    totalMinor={chosenTotal}
                    disabled={rowOpen}
                    onPay={payMany}
                    onOpen={setBulkOpen}
                  />
                )}

                <BillsList
                  bills={bills}
                  today={today}
                  selected={selected}
                  locked={rowOpen || bulkOpen}
                  onSelect={select}
                  onOpen={setRowOpen}
                  onPay={pay}
                  onSaveDetails={saveDetails}
                  onUndo={undo}
                />

                {unpaidTab ? (
                  <p className="mt-2 text-right text-sm text-gray-600">
                    {t('bills.total')}{' '}
                    <span className="font-medium">
                      {formatMoney(bills.reduce((sum, bill) => sum + bill.amountMinor, 0))}
                    </span>
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

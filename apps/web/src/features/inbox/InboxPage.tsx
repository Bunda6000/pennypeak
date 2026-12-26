import type {
  AutomaticItemResponse,
  BillResponse,
  BillsInboxResponse,
  InboxItemResponse,
  InboxResponse,
  ReadWithAiResponse,
} from '@pennypeak/shared';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { rateText } from '../../rateText';
import { formatForeign, formatMoney, getCurrency } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { editableAmount, parseMinor } from '../spending/amount';
import { formatMonth } from '../spending/months';
import { formatDueDate } from '../obligations/obligationText';
import { EitherDay } from '../../components/EitherDay';
import { Switch } from '../../components/Switch';
import { AiEmailSheet } from './AiEmailSheet';
import { ForwardingPanel } from './ForwardingPanel';
import { MailboxPanel } from './MailboxPanel';

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; inbox: InboxResponse; bills: BillResponse[] };

const button = 'min-h-11 rounded-xl px-4 text-sm font-medium disabled:opacity-50';
const primary = `${button} bg-emerald-700 text-white shadow-sm hover:bg-emerald-800`;
const quiet = `${button} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;

/** "4 Dec" style day for a "YYYY-MM-DD" string. */
const dayText = (value: string) => formatDueDate({ dueDate: value });
/** The same with the year when it is not this one: around New Year a bare "Jan 8" is unclear. */
const dueText = (value: string) =>
  value.slice(0, 4) === localDay().slice(0, 4)
    ? dayText(value)
    : `${dayText(value)}, ${value.slice(0, 4)}`;

function billLabel(bill: BillResponse): string {
  return `${bill.obligationName} · ${formatDueDate(bill)} · ${formatMoney(bill.amountMinor)}`;
}

/** What the person added to what the email says. */
interface Said {
  dueDate?: string;
  paidOn?: string;
  amountMinor?: number;
  everyMonth?: boolean;
}

function Card({
  item,
  bills,
  busy,
  asking,
  onAskAi,
  onConfirm,
  onIgnore,
}: {
  item: InboxItemResponse;
  bills: BillResponse[];
  busy: boolean;
  /** AI is reading this email right now. */
  asking: boolean;
  onAskAi: () => void;
  onConfirm: (ids: string[], trust: boolean, said: Said) => void;
  onIgnore: () => void;
}) {
  const { t } = useT();
  const [fixing, setFixing] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [trust, setTrust] = useState(false);
  const [due, setDue] = useState('');
  const [askDue, setAskDue] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [changing, setChanging] = useState(false);
  const [askAmount, setAskAmount] = useState(false);
  const [everyMonth, setEveryMonth] = useState(item.everyMonth);
  const [typing, setTyping] = useState(false);
  const suggested = item.suggestedBillIds
    .map((id) => bills.find((b) => b.id === id))
    .filter((b): b is BillResponse => b !== undefined);
  const invoice = item.kind === 'invoice';
  const { foreign } = item;
  // Nothing but the sender could be read: the person says what it costs.
  const unread = invoice && item.amountMinor === null && !foreign;
  const amount =
    item.amountMinor !== null
      ? formatMoney(item.amountMinor)
      : foreign
        ? formatForeign(foreign.amountMinor, foreign.currency)
        : '?';
  const headline = unread
    ? t('inbox.unread', { name: item.name })
    : invoice
      ? t(item.dueDate ? 'inbox.invoice' : 'inbox.invoiceNoDue', {
          name: item.name,
          amount,
          due: item.dueDate ? dueText(item.dueDate) : '',
        })
      : t('inbox.payment', {
          name: item.name,
          amount,
          day: item.paidOn ? dayText(item.paidOn) : t('inbox.today'),
        });
  // First the choice: AI reads it, or the person types it in.
  const choosing = unread && item.aiOffer && !typing && !fixing;
  const ready = !fixing && !choosing && item.outcome !== 'review';
  // An invoice nobody planned: it goes into the plan, and only a missing due date is asked for.
  const newBill = ready && item.outcome === 'new_bill';
  // What AI read can be corrected, the date too.
  const needsDue = newBill && (!item.dueDate || changing);
  // "01/08/2027" on a bill that does not say whether the month or the day comes first.
  const eitherDay = ready && item.dayOptions?.length === 2 ? item.dayOptions : null;
  // An amount in another currency without a rate is asked for; a converted one can be corrected.
  const typesAmount =
    !choosing && (unread || changing || (foreign !== null && item.amountMinor === null));
  const paid = amount;
  const planned = item.plannedAmountMinor === null ? '?' : formatMoney(item.plannedAmountMinor);
  const billNames = suggested.map(billLabel).join(', ');

  /** Confirms with what the person typed, or shows what is still missing. */
  const confirm = (ids: string[]) => {
    const typed = typesAmount ? parseMinor(amountText) : null;
    const noAmount = typesAmount && !(typed && typed > 0);
    const noDue = (needsDue || eitherDay !== null) && !due;
    setAskAmount(noAmount);
    setAskDue(noDue);
    if (noAmount || noDue) return;
    onConfirm(ids, trust, {
      ...(typed && { amountMinor: typed }),
      ...(needsDue && { dueDate: due }),
      ...(eitherDay && (invoice ? { dueDate: due } : { paidOn: due })),
      ...(newBill && { everyMonth }),
    });
  };

  return (
    <li className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <p className="text-xs uppercase tracking-wide text-gray-500">{item.from}</p>
      <p className="mt-1 font-medium">{headline}</p>
      {unread && <p className="text-sm text-gray-600">{item.subject}</p>}
      {item.readByAi && <p className="mt-1 text-sm text-amber-700">{t('aiMail.readByAi')}</p>}
      {foreign && foreign.rate !== null && foreign.rateDay && (
        <p className="text-sm text-gray-600">
          {t('inbox.rate', {
            original: formatForeign(foreign.amountMinor, foreign.currency),
            rate: rateText(foreign.rate),
            day: dueText(foreign.rateDay),
          })}
        </p>
      )}
      {item.reference && (
        <p className="text-sm text-gray-600">{t('inbox.ref', { ref: item.reference })}</p>
      )}
      {item.hasInterest && <p className="text-sm text-amber-700">{t('inbox.interest')}</p>}

      {ready && (
        <p
          className={`mt-2 text-sm ${item.outcome === 'paid_differs' ? 'text-amber-700' : 'text-gray-800'}`}
        >
          {item.outcome === 'update_bill' && t('inbox.setOn', { bill: billNames })}
          {item.outcome === 'new_bill' &&
            item.dueDate &&
            t('inbox.newBill', { month: formatMonth(item.dueDate.slice(0, 7)) })}
          {item.outcome === 'paid_match' && t('inbox.paidMatch', { planned, bill: billNames })}
          {item.outcome === 'paid_differs' &&
            t(item.amountMinor === null ? 'inbox.markPaid' : 'inbox.paidDiffers', {
              planned,
              paid,
              bill: billNames,
            })}
          {item.outcome === 'add_expense' && t('inbox.addExpense')}
        </p>
      )}
      {typesAmount && (
        <div className="mt-2">
          <label htmlFor={`amount-${item.id}`} className="block text-sm text-gray-800">
            {t(item.amountMinor === null ? 'inbox.howMuch' : 'inbox.amountIn', {
              currency: getCurrency(),
            })}
          </label>
          <input
            id={`amount-${item.id}`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            className="mt-1 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
            value={amountText}
            onChange={(e) => {
              setAmountText(e.target.value);
              setAskAmount(false);
            }}
            aria-invalid={askAmount || undefined}
            aria-describedby={askAmount ? `amount-error-${item.id}` : undefined}
          />
          {askAmount && (
            <p id={`amount-error-${item.id}`} role="alert" className="mt-1 text-sm text-red-700">
              {t('inbox.amountMissing')}
            </p>
          )}
        </div>
      )}
      {eitherDay && (
        <EitherDay
          options={eitherDay}
          value={due}
          missing={askDue}
          onChange={(day) => {
            setDue(day);
            setAskDue(false);
          }}
        />
      )}
      {needsDue && !eitherDay && (
        <div className="mt-2">
          <label htmlFor={`due-${item.id}`} className="block text-sm text-gray-800">
            {t(unread || changing ? 'inbox.dueWhen' : 'inbox.newBillWhen')}
          </label>
          <input
            id={`due-${item.id}`}
            type="date"
            className="mt-1 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
            value={due}
            onChange={(e) => {
              setDue(e.target.value);
              setAskDue(false);
            }}
            aria-invalid={askDue || undefined}
            aria-describedby={askDue ? `due-error-${item.id}` : undefined}
          />
          {askDue && (
            <p id={`due-error-${item.id}`} role="alert" className="mt-1 text-sm text-red-700">
              {t('inbox.dueMissing')}
            </p>
          )}
        </div>
      )}
      {!ready && !fixing && !choosing && (
        <p className="mt-2 text-sm text-gray-600">{t('inbox.noMatch')}</p>
      )}

      {fixing && (
        <fieldset className="mt-2">
          <legend className="text-sm text-gray-700">
            {t(invoice ? 'inbox.pickOne' : 'inbox.pickMany')}
          </legend>
          {bills.length === 0 && <p className="text-sm text-gray-600">{t('inbox.noBills')}</p>}
          {bills.map((bill) => (
            <label key={bill.id} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type={invoice ? 'radio' : 'checkbox'}
                name={`pick-${item.id}`}
                checked={chosen.includes(bill.id)}
                onChange={(e) =>
                  setChosen((now) =>
                    invoice
                      ? [bill.id]
                      : e.target.checked
                        ? [...now, bill.id]
                        : now.filter((id) => id !== bill.id),
                  )
                }
              />
              {billLabel(bill)}
            </label>
          ))}
        </fieldset>
      )}

      {newBill && (
        <div className="mt-2 border-t border-gray-100 pt-1">
          <Switch
            label={t('inbox.everyMonth')}
            on={everyMonth}
            disabled={busy}
            onChange={setEveryMonth}
          />
        </div>
      )}

      {item.canTrust && !fixing && (
        <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
          {t('inbox.trustNext')}
        </label>
      )}

      {asking && (
        <p role="status" className="mt-2 text-sm text-gray-700">
          {t('aiMail.reading')}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {choosing && (
          <>
            <button type="button" className={primary} disabled={busy} onClick={onAskAi}>
              {t('aiMail.read')}
            </button>
            <button type="button" className={quiet} disabled={busy} onClick={() => setTyping(true)}>
              {t('aiMail.type')}
            </button>
          </>
        )}
        {ready && (
          <button
            type="button"
            className={primary}
            disabled={busy}
            onClick={() => confirm(suggested.map((b) => b.id))}
          >
            {t(newBill ? 'inbox.addToPlan' : 'inbox.confirm')}
          </button>
        )}
        {newBill || choosing ? null : fixing ? (
          <button
            type="button"
            className={primary}
            disabled={busy || chosen.length === 0}
            onClick={() => confirm(chosen)}
          >
            {t('inbox.confirm')}
          </button>
        ) : (
          <button type="button" className={quiet} disabled={busy} onClick={() => setFixing(true)}>
            {t('inbox.fix')}
          </button>
        )}
        <button type="button" className={quiet} disabled={busy} onClick={onIgnore}>
          {t('inbox.ignore')}
        </button>
      </div>
      {item.aiOffer && !choosing && !fixing && (
        <button
          type="button"
          className="mt-2 mr-4 min-h-11 text-sm text-emerald-700 underline"
          disabled={busy}
          onClick={onAskAi}
        >
          {t('aiMail.read')}
        </button>
      )}
      {ready && (foreign || item.readByAi) && item.amountMinor !== null && !changing && (
        <button
          type="button"
          className="mt-2 mr-4 min-h-11 text-sm text-emerald-700 underline"
          disabled={busy}
          onClick={() => {
            setAmountText(editableAmount(item.amountMinor!));
            if (item.dueDate) setDue(item.dueDate);
            setChanging(true);
          }}
        >
          {t(item.readByAi && newBill && item.dueDate ? 'aiMail.change' : 'inbox.changeAmount')}
        </button>
      )}
      {item.outcome === 'new_bill' && bills.length > 0 && (
        <button
          type="button"
          className="mt-2 min-h-11 text-sm text-emerald-700 underline"
          disabled={busy}
          onClick={() => setFixing(!fixing)}
        >
          {t(fixing ? 'inbox.isNewBill' : 'inbox.otherBill')}
        </button>
      )}
    </li>
  );
}

/** What emails of trusted senders did without asking, each with a way back. */
function Automatic({
  items,
  busy,
  onUndo,
}: {
  items: AutomaticItemResponse[];
  busy: boolean;
  onUndo: (id: string) => void;
}) {
  const { t } = useT();
  const what = (item: AutomaticItemResponse) => {
    const day = item.day ? dueText(item.day) : t('inbox.today');
    if (item.did === 'paid') return t('inbox.autoPaid', { day });
    if (item.did === 'expense') return t('inbox.autoExpense', { day });
    return t('inbox.autoPlanned', { day });
  };
  return (
    <div className="mt-6">
      <h2 className="font-display text-base font-semibold">{t('inbox.autoTitle')}</h2>
      <ul className="mt-2 divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white px-4 shadow-sm">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-medium">
                {[item.name, item.amountMinor === null ? null : formatMoney(item.amountMinor)]
                  .filter(Boolean)
                  .join(', ')}
              </p>
              <p className="text-sm text-gray-600">{what(item)}</p>
            </div>
            <button
              type="button"
              className={`${quiet} shrink-0`}
              disabled={busy}
              aria-label={t('inbox.undoName', { name: item.name })}
              onClick={() => onUndo(item.id)}
            >
              {t('inbox.undo')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Emails read from bills and payment confirmations. Nothing changes until the person
 * confirms a card; an invoice sets the real amount and number on its bill, a payment marks it paid.
 */
export function InboxPage() {
  const { state, authedGet, authedSend, changeAiEmailBills } = useAuth();
  const aiOn = state.status === 'authenticated' && Boolean(state.user.aiEmailBills);
  const { t } = useT();
  /** The email AI is reading, and the one waiting for the person to agree to it. */
  const [asking, setAsking] = useState<string | null>(null);
  const [consentFor, setConsentFor] = useState<string | null>(null);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [paste, setPaste] = useState({ from: '', subject: '', text: '' });

  const fetchAll = useCallback(async (): Promise<Load> => {
    const asOf = localDay();
    const [inbox, due, overdue] = await Promise.all([
      authedGet<InboxResponse>('/inbox'),
      authedGet<BillsInboxResponse>(`/bills/inbox?tab=due&asOf=${asOf}`),
      authedGet<BillsInboxResponse>(`/bills/inbox?tab=overdue&asOf=${asOf}`),
    ]);
    return { status: 'ready', inbox, bills: [...overdue.bills, ...due.bills] };
  }, [authedGet]);

  useEffect(() => {
    let active = true;
    fetchAll()
      .then((next) => active && setLoad(next))
      .catch(() => active && setLoad({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [fetchAll]);

  // The person goes to their mail and comes back: the code or the first bill is there without a reload.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      fetchAll()
        .then(setLoad)
        .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [fetchAll]);

  async function act(
    run: () => Promise<unknown>,
    failed: 'inbox.failed' | 'inbox.undoFailed' | 'aiMail.failed' = 'inbox.failed',
  ) {
    setBusy(true);
    setMessage(null);
    try {
      await run();
      setLoad(await fetchAll());
    } catch {
      setMessage(t(failed));
    } finally {
      setBusy(false);
    }
  }

  async function askAi(id: string) {
    setAsking(id);
    await act(async () => {
      const { result } = await authedSend<ReadWithAiResponse>(
        'POST',
        `/inbox/${id}/read-with-ai`,
        {},
      );
      if (result !== 'read') setMessage(t(`aiMail.${result}`));
    }, 'aiMail.failed');
    setAsking(null);
  }

  async function answerConsent(agreed: boolean) {
    const id = consentFor;
    if (!agreed || !id) return setConsentFor(null);
    setBusy(true);
    try {
      await changeAiEmailBills(true);
    } catch {
      setMessage(t('aiMail.failed'));
      setBusy(false);
      setConsentFor(null);
      return;
    }
    setConsentFor(null);
    await askAi(id);
  }

  async function submitPaste(event: FormEvent) {
    event.preventDefault();
    await act(async () => {
      const result = await authedSend<InboxResponse & { accepted: boolean }>(
        'POST',
        '/inbox/paste',
        paste,
      );
      setMessage(result.accepted ? null : t('inbox.notBill'));
      setPaste({ from: '', subject: '', text: '' });
      setPasting(false);
    });
  }

  const inbox = load.status === 'ready' ? load.inbox : null;
  const forwarding = inbox?.address ? (
    <ForwardingPanel
      address={inbox.address}
      confirmation={inbox.confirmation}
      inUse={inbox.forwardingInUse}
      busy={busy}
      onRenew={() => void act(() => authedSend('POST', '/inbox/address/new', {}))}
      onConfirmed={(id) => void act(() => authedSend('POST', `/inbox/${id}/ignore`, {}))}
    />
  ) : null;
  // Setting up comes first; once there are bills to review, they do.
  const setUpFirst = load.status === 'ready' && load.inbox.items.length === 0;

  return (
    <section className="mx-auto max-w-md p-4 md:p-6">
      <Link to="/bills" className="text-sm text-emerald-700 underline">
        {t('exp.backBills')}
      </Link>
      <h1 className="mt-3 font-display text-xl font-bold sm:text-2xl">{t('inbox.title')}</h1>

      {load.status === 'loading' && <p className="mt-4 text-gray-600">{t('inbox.loading')}</p>}
      {load.status === 'error' && (
        <p role="alert" className="mt-4 text-red-700">
          {t('inbox.loadFailed')}
        </p>
      )}
      {load.status === 'ready' && (
        <>
          {!forwarding && <p className="mt-1 text-sm text-gray-600">{t('inbox.pasteHint')}</p>}
          {message && (
            <p role="status" className="mt-3 text-sm text-gray-800">
              {message}
            </p>
          )}
          {load.inbox.items.length === 0 ? (
            // While forwarding is being set up, the card itself says what this screen is for.
            (!forwarding || load.inbox.forwardingInUse) && (
              <p className="mt-4 text-gray-700">{t('inbox.empty')}</p>
            )
          ) : (
            <ul className="mt-4 space-y-3">
              {load.inbox.items.map((item) => (
                <Card
                  // After AI read it, the card starts afresh.
                  key={`${item.id}-${item.readByAi}`}
                  item={item}
                  bills={load.bills}
                  busy={busy}
                  asking={asking === item.id}
                  onAskAi={() => (aiOn ? void askAi(item.id) : setConsentFor(item.id))}
                  onConfirm={(ids, trust, said) =>
                    act(() =>
                      authedSend('POST', `/inbox/${item.id}/confirm`, {
                        billIds: ids,
                        ...(trust && { trustSender: true }),
                        ...said,
                      }),
                    )
                  }
                  onIgnore={() => act(() => authedSend('POST', `/inbox/${item.id}/ignore`, {}))}
                />
              ))}
            </ul>
          )}

          {setUpFirst && forwarding}

          {load.inbox.automatic?.length > 0 && (
            <Automatic
              items={load.inbox.automatic}
              busy={busy}
              onUndo={(id) =>
                act(() => authedSend('POST', `/inbox/${id}/undo`, {}), 'inbox.undoFailed')
              }
            />
          )}

          {load.inbox.trustedSenders.length > 0 && (
            <div className="mt-6">
              <h2 className="font-display text-base font-semibold">{t('inbox.trustedTitle')}</h2>
              <ul className="mt-2 space-y-1">
                {load.inbox.trustedSenders.map((from) => (
                  <li key={from} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">{from}</span>
                    <button
                      type="button"
                      className={quiet}
                      disabled={busy}
                      onClick={() => act(() => authedSend('POST', '/inbox/untrust', { from }))}
                    >
                      {t('inbox.untrust')}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!setUpFirst && forwarding}
          <MailboxPanel
            second={forwarding !== null}
            onChanged={() => void act(async () => undefined)}
          />

          <div className="mt-6">
            {!pasting ? (
              <button type="button" className={quiet} onClick={() => setPasting(true)}>
                {t('inbox.pasteOpen')}
              </button>
            ) : (
              <form onSubmit={submitPaste} className="space-y-2">
                <label className="block text-sm">
                  {t('inbox.pasteFrom')}
                  <input
                    className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
                    value={paste.from}
                    onChange={(e) => setPaste({ ...paste, from: e.target.value })}
                    required
                  />
                </label>
                <label className="block text-sm">
                  {t('inbox.pasteSubject')}
                  <input
                    className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
                    value={paste.subject}
                    onChange={(e) => setPaste({ ...paste, subject: e.target.value })}
                    required
                  />
                </label>
                <label className="block text-sm">
                  {t('inbox.pasteText')}
                  <textarea
                    className="mt-1 h-40 w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
                    value={paste.text}
                    onChange={(e) => setPaste({ ...paste, text: e.target.value })}
                    required
                  />
                </label>
                <button type="submit" className={primary} disabled={busy}>
                  {t('inbox.pasteRead')}
                </button>
              </form>
            )}
          </div>
        </>
      )}
      {consentFor && <AiEmailSheet busy={busy} onAnswer={(agreed) => void answerConsent(agreed)} />}
    </section>
  );
}

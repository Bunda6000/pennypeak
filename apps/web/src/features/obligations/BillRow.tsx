import { dateFormat } from '../../i18n/dates';
import type { BillResponse } from '@pennypeak/shared';
import { useState } from 'react';
import { formatMoney } from '../../money';
import { currentLocale } from '../../i18n/language';
import { useT } from '../../i18n/translate';
import { swipeIcons, SwipeRow } from '../../components/SwipeRow';
import { BillDetailsForm, type BillDetailsValues } from './BillDetailsForm';
import { BillPayForm, type PaymentValues } from './BillPayForm';
import { Expand } from '../../motion/Expand';
import { RemoveObligation } from './RemoveObligation';
import { PayTick } from './PayTick';
import type { PayState } from './useInstantPay';
import { describeLate, formatDueDate } from './obligationText';

interface BillRowProps {
  bill: BillResponse;
  /** The phone's own day, "YYYY-MM-DD". */
  today: string;
  /** Set once the bill was marked as paid here, until the list is loaded again. */
  state?: PayState | undefined;
  /** Several bills are being picked, so each row has a check box. */
  selecting: boolean;
  selected: boolean;
  /** Another action (a row, or paying several) is open, so this row waits. */
  locked: boolean;
  onSelect: (selected: boolean) => void;
  /** Called when this row opens or closes. */
  onOpen: (open: boolean) => void;
  /** One tap: today, for what the bill costs now. */
  onPay: () => Promise<unknown>;
  /** With another day or amount. Throw the ApiError to show the server's message in the form. */
  onPayWith: (values: PaymentValues) => Promise<void>;
  onSaveDetails: (values: BillDetailsValues) => Promise<void>;
  /** One-time bills only: the others are deleted under Recurring. */
  onDelete: () => Promise<void>;
}

/** One bill to pay: one tap on the round button pays it, a tap on the row opens the rest in place. */
export function BillRow(props: BillRowProps) {
  const { bill, today, locked, state } = props;
  const { t } = useT();
  const [open, setOpenState] = useState(false);
  const [details, setDetails] = useState(false);
  const [removing, setRemoving] = useState(false);

  const setOpen = (next: boolean) => {
    setOpenState(next);
    if (!next) {
      setDetails(false);
      setRemoving(false);
    }
    props.onOpen(next);
  };
  const close = () => setOpen(false);

  const late = bill.status === 'overdue' ? describeLate(bill.dueDate, today) : '';
  const waiting = locked && !open;

  return (
    <SwipeRow
      as="li"
      data-open={open}
      className={state === 'leaving' ? 'pp-leaving' : ''}
      contentClassName="py-1 pr-3 pl-3"
      disabled={locked || open || state !== undefined}
      left={{
        label: t('bills.details'),
        name: t('bills.detailsName', { name: bill.obligationName }),
        icon: swipeIcons.info,
        tone: 'light',
        onAction: () => {
          setOpen(true);
          setDetails(true);
        },
      }}
      right={{
        label: t('bills.pay'),
        name: t('bills.payName', { name: bill.obligationName }),
        icon: swipeIcons.check,
        tone: 'gold',
        onAction: () => void props.onPay(),
      }}
    >
      <div className="flex items-center gap-2">
        {props.selecting && (
          <label className="-ml-3 flex size-12 shrink-0 items-center justify-center">
            <input
              type="checkbox"
              checked={props.selected}
              disabled={locked || open}
              onChange={(event) => props.onSelect(event.target.checked)}
              aria-label={t('bills.select', {
                name: bill.obligationName,
                date: formatDueDate(bill),
              })}
              className="size-5"
            />
          </label>
        )}
        <button
          type="button"
          aria-expanded={open}
          disabled={waiting || state !== undefined}
          onClick={() => setOpen(!open)}
          className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-xl text-left disabled:opacity-50"
        >
          <span
            aria-hidden="true"
            className="flex size-11 shrink-0 flex-col items-center justify-center rounded-xl bg-gray-100 leading-none"
          >
            <span className="text-base font-semibold">{Number(bill.dueDate.slice(8))}</span>
            <span className="mt-0.5 text-[10px] uppercase text-gray-600">
              {dateFormat(currentLocale(), { month: 'short', timeZone: 'UTC' }).format(
                new Date(`${bill.dueDate}T00:00:00Z`),
              )}
            </span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{bill.obligationName}</span>
            <span className="block text-xs text-gray-600">
              {t('bills.dueOn', { date: formatDueDate(bill) })}
              {` · ${bill.payee ?? bill.categoryName}`}
            </span>
            {late && <span className="block text-xs font-medium text-red-700">{late}</span>}
            {bill.invoiceRef && (
              <span className="block text-xs text-gray-600">
                {t('bills.invoice', { ref: bill.invoiceRef })}
              </span>
            )}
            {bill.actualAmountMinor !== null && (
              <span className="block text-xs text-gray-600">
                {t('bills.actualNote', { amount: formatMoney(bill.expectedAmountMinor) })}
              </span>
            )}
          </span>
          <span className="shrink-0 font-medium">{formatMoney(bill.amountMinor)}</span>
        </button>
        <PayTick
          name={bill.obligationName}
          paid={state !== undefined}
          disabled={locked || open}
          onPay={() => void props.onPay()}
        />
      </div>

      <Expand open={open}>
        <div className="pb-3">
          {details ? (
            <BillDetailsForm
              expectedAmountMinor={bill.expectedAmountMinor}
              actualAmountMinor={bill.actualAmountMinor}
              invoiceRef={bill.invoiceRef}
              onSave={async (values) => {
                await props.onSaveDetails(values);
                close();
              }}
              onCancel={close}
            />
          ) : (
            <>
              <BillPayForm
                amountMinor={bill.amountMinor}
                onPay={async (values) => {
                  await props.onPayWith(values);
                  close();
                }}
                onCancel={close}
              />
              <button
                type="button"
                onClick={() => setDetails(true)}
                aria-label={t('bills.detailsName', { name: bill.obligationName })}
                className="mt-1 min-h-12 w-full rounded-xl text-sm font-medium text-emerald-700"
              >
                {t('bills.details')}
              </button>
              {bill.oneTime && !removing && (
                <button
                  type="button"
                  onClick={() => setRemoving(true)}
                  className="min-h-12 w-full rounded-xl text-sm font-medium text-red-700"
                >
                  {t('bills.deleteOne')}
                </button>
              )}
              {removing && (
                <RemoveObligation
                  name={bill.obligationName}
                  onDelete={props.onDelete}
                  onArchive={props.onDelete}
                  onCancel={() => setRemoving(false)}
                />
              )}
            </>
          )}
        </div>
      </Expand>
    </SwipeRow>
  );
}

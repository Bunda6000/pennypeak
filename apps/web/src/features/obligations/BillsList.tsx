import type { BillResponse } from '@pennypeak/shared';
import type { BillDetailsValues } from './BillDetailsForm';
import type { PaymentValues } from './BillPayForm';
import { BillRow } from './BillRow';
import type { PayState } from './useInstantPay';

interface BillsListProps {
  label: string;
  bills: BillResponse[];
  today: string;
  states: ReadonlyMap<string, PayState>;
  selecting: boolean;
  selected: ReadonlySet<string>;
  /** Something is open (a bill, or paying several), so every other row waits. */
  locked: boolean;
  onSelect: (id: string, selected: boolean) => void;
  onOpen: (open: boolean) => void;
  onPay: (bill: BillResponse) => Promise<unknown>;
  onPayWith: (id: string, values: PaymentValues) => Promise<void>;
  onSaveDetails: (id: string, values: BillDetailsValues) => Promise<void>;
  onDelete: (bill: BillResponse) => Promise<void>;
}

/** Bills to pay, in the order given. */
export function BillsList(props: BillsListProps) {
  return (
    <ul
      aria-label={props.label}
      className="pp-stage mt-2 flex flex-col divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"
    >
      {props.bills.map((bill) => (
        <BillRow
          key={bill.id}
          bill={bill}
          today={props.today}
          state={props.states.get(bill.id)}
          selecting={props.selecting}
          selected={props.selected.has(bill.id)}
          locked={props.locked}
          onSelect={(value) => props.onSelect(bill.id, value)}
          onOpen={props.onOpen}
          onPay={() => props.onPay(bill)}
          onPayWith={(values) => props.onPayWith(bill.id, values)}
          onSaveDetails={(values) => props.onSaveDetails(bill.id, values)}
          onDelete={() => props.onDelete(bill)}
        />
      ))}
    </ul>
  );
}

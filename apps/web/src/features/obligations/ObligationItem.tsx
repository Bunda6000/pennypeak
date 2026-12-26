import { useT } from '../../i18n/translate';
import type {
  CategoryGroupResponse,
  CreateExtraPaymentData,
  CreateLoanData,
  CreateObligationData,
  CreateRateChangeData,
  EditInstallmentData,
  PayOffLoanData,
  ObligationResponse,
} from '@pennypeak/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { localDay } from '../../format';
import { formatMoney } from '../../money';
import { InstallmentForm } from './InstallmentForm';
import { describeInstallmentPlan, describeInstallmentProgress } from './installmentText';
import { LoanForm } from './LoanForm';
import { ExtraPaymentForm } from './ExtraPaymentForm';
import {
  currentLoanTerms,
  describeExtraPayment,
  describeLoan,
  describeRateChange,
  estimateStillOwed,
  payoffDay,
} from './loanText';
import { PayOffForm } from './PayOffForm';
import { ObligationForm } from './ObligationForm';
import { describeObligation } from './obligationText';
import { RateChangeForm } from './RateChangeForm';
import { RemoveObligation } from './RemoveObligation';

interface ObligationItemProps {
  obligation: ObligationResponse;
  groups: CategoryGroupResponse[];
  /** Something else is being added or edited. */
  locked: boolean;
  onEdit: (values: CreateObligationData) => Promise<void>;
  onEditLoan: (values: CreateLoanData) => Promise<void>;
  onEditInstallment: (values: EditInstallmentData) => Promise<void>;
  onRateChange: (values: CreateRateChangeData) => Promise<void>;
  onExtraPayment: (values: CreateExtraPaymentData) => Promise<void>;
  onPayOff: (values: PayOffLoanData) => Promise<void>;
  onDelete: () => Promise<void>;
  onArchive: () => Promise<void>;
  /** Called when this row starts or stops being edited. */
  onEditing: (editing: boolean) => void;
}

const small =
  'min-w-12 rounded-xl border border-gray-300 bg-white px-2 py-1 text-sm hover:bg-gray-50 disabled:opacity-40';

/** One recurring bill in the list: view, or edit in place. */
export function ObligationItem({
  obligation,
  groups,
  locked,
  onEdit,
  onEditLoan,
  onEditInstallment,
  onRateChange,
  onExtraPayment,
  onPayOff,
  onDelete,
  onArchive,
  onEditing,
}: ObligationItemProps) {
  const { t } = useT();
  const [mode, setMode] = useState<'view' | 'edit' | 'rate' | 'extra' | 'payoff' | 'remove'>(
    'view',
  );
  const editing = mode === 'edit';
  const isLoan = obligation.kind === 'loan' && obligation.loan !== null;

  const stop = () => {
    setMode('view');
    onEditing(false);
  };
  const start = (next: 'edit' | 'rate' | 'extra' | 'payoff' | 'remove') => {
    setMode(next);
    onEditing(true);
  };

  if (mode === 'extra' && isLoan) {
    return (
      <li className="p-3">
        <p className="mb-3 font-medium">{t('itm.extraOn', { name: obligation.name })}</p>
        <ExtraPaymentForm
          loan={obligation}
          onSave={async (values) => {
            await onExtraPayment(values);
            stop();
          }}
          onCancel={stop}
        />
      </li>
    );
  }

  if (mode === 'payoff' && isLoan) {
    return (
      <li className="p-3">
        <p className="mb-3 font-medium">{t('itm.payOff', { name: obligation.name })}</p>
        <PayOffForm
          loan={obligation}
          onSave={async (values) => {
            await onPayOff(values);
            stop();
          }}
          onCancel={stop}
        />
      </li>
    );
  }

  if (editing && isLoan) {
    return (
      <li className="p-3">
        <p className="mb-3 font-medium">{t('itm.editLoan')}</p>
        <LoanForm
          groups={groups}
          initial={obligation}
          onSave={async (values) => {
            await onEditLoan(values);
            stop();
          }}
          onCancel={stop}
        />
      </li>
    );
  }

  if (mode === 'rate' && isLoan) {
    return (
      <li className="p-3">
        <p className="mb-3 font-medium">{t('itm.rateFor', { name: obligation.name })}</p>
        <RateChangeForm
          loan={obligation}
          onSave={async (values) => {
            await onRateChange(values);
            stop();
          }}
          onCancel={stop}
        />
      </li>
    );
  }

  if (editing && obligation.installment) {
    return (
      <li className="p-3">
        <p className="mb-3 font-medium">{t('itm.editInstallment')}</p>
        <InstallmentForm
          groups={groups}
          initial={obligation}
          onSave={async (values) => {
            await onEditInstallment(values);
            stop();
          }}
          onCancel={stop}
        />
      </li>
    );
  }

  if (editing) {
    return (
      <li className="p-3">
        <p className="mb-3 font-medium">{t('itm.editBill')}</p>
        <ObligationForm
          groups={groups}
          initial={obligation}
          submitLabel={t('itm.saveChanges')}
          onSave={async (values) => {
            await onEdit(values);
            stop();
          }}
          onCancel={stop}
        />
      </li>
    );
  }

  const today = localDay();
  // A loan shows the payment in force now, which a rate change may have moved.
  const payment = isLoan
    ? currentLoanTerms(obligation, today.slice(0, 7)).monthlyPaymentMinor
    : obligation.expectedAmountMinor;
  const stillOwed = isLoan ? estimateStillOwed(obligation, today.slice(0, 7)) : null;
  const paidOff = obligation.loan ? payoffDay(obligation.loan) !== null : false;
  const label = `${obligation.name}, ${formatMoney(payment)}`;

  return (
    <li className="p-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium">{obligation.name}</p>
          <p className="text-xs text-gray-600">
            {[obligation.payee, obligation.categoryName].filter(Boolean).join(' · ')}
          </p>
          {obligation.kind === 'loan' && obligation.loan && (
            <p className="text-xs text-gray-600">{describeLoan(obligation.loan)}</p>
          )}
          {obligation.loan?.extraPayments.map((payment) => (
            <p key={payment.id} className="text-xs text-gray-600">
              {describeExtraPayment(payment)}
            </p>
          ))}
          {obligation.installment && (
            <>
              <p className="text-xs text-gray-600">
                {describeInstallmentPlan(obligation.installment)}
              </p>
              <p className="text-xs text-gray-600">
                {describeInstallmentProgress(obligation.installment)}
              </p>
            </>
          )}
          {stillOwed !== null && (
            <p className="text-xs text-gray-600">
              {t('itm.stillOwed', { amount: formatMoney(stillOwed) })}
            </p>
          )}
          {obligation.loan?.rateChanges.map((change) => (
            <p key={change.effectiveMonth} className="text-xs text-gray-600">
              {describeRateChange(change)}
            </p>
          ))}
          <p className="text-xs text-gray-600">
            {obligation.fromInvoices ? t('itm.fromInvoices') : describeObligation(obligation)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-medium">
            {obligation.fromInvoices
              ? t('itm.about', { amount: formatMoney(payment) })
              : formatMoney(payment)}
          </p>
        </div>
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <Link
          to={`/obligations/${obligation.id}/history`}
          aria-label={t('itm.historyOf', { name: obligation.name })}
          className={`${small} inline-flex items-center justify-center`}
        >
          {t('itm.history')}
        </Link>
        {isLoan && !paidOff && (
          <button
            type="button"
            disabled={locked}
            aria-label={t('itm.extraAria', { name: obligation.name })}
            onClick={() => start('extra')}
            className={small}
          >
            {t('itm.extra')}
          </button>
        )}
        {isLoan && !paidOff && (
          <button
            type="button"
            disabled={locked}
            aria-label={t('itm.payOffAria', { name: obligation.name })}
            onClick={() => start('payoff')}
            className={small}
          >
            {t('itm.payOffBtn')}
          </button>
        )}
        {isLoan && !paidOff && (
          <button
            type="button"
            disabled={locked}
            aria-label={t('itm.rateAria', { label })}
            onClick={() => start('rate')}
            className={small}
          >
            {t('itm.rateBtn')}
          </button>
        )}
        <button
          type="button"
          disabled={locked}
          aria-label={t('itm.editAria', { label })}
          onClick={() => start('edit')}
          className={small}
        >
          {t('itm.edit')}
        </button>
        <button
          type="button"
          disabled={locked}
          aria-label={t('itm.deleteAria', { name: obligation.name })}
          onClick={() => start('remove')}
          className={small}
        >
          {t('obl.delete')}
        </button>
      </div>
      {mode === 'remove' && (
        <RemoveObligation
          name={obligation.name}
          onDelete={async () => {
            await onDelete();
            stop();
          }}
          onArchive={async () => {
            await onArchive();
            stop();
          }}
          onCancel={stop}
        />
      )}
    </li>
  );
}

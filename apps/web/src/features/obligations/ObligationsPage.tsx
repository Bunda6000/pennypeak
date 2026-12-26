import type {
  CategoriesResponse,
  CreateExtraPaymentData,
  CreateInstallmentData,
  CreateLoanData,
  CreateObligationData,
  EditInstallmentData,
  ObligationResponse,
  CreateRateChangeData,
  PayOffLoanData,
  ObligationsResponse,
} from '@pennypeak/shared';
import { LoadErrorText } from '../../components/LoadErrorText';
import { PageHeader } from '../../components/PageHeader';
import { useT } from '../../i18n/translate';
import { Expand } from '../../motion/Expand';
import { Swap } from '../../motion/Swap';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { GroupNameForm } from './GroupNameForm';
import { InstallmentForm } from './InstallmentForm';
import { ObligationGroupCard } from './ObligationGroupCard';
import { LoanForm } from './LoanForm';
import { ObligationForm } from './ObligationForm';
import { ObligationItem } from './ObligationItem';

type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

interface PageData {
  obligations: ObligationsResponse;
  groups: CategoriesResponse['groups'];
}

/** The body of an edit: the recurrence cannot change, so only the fields that belong to it. */
function updateBody(values: CreateObligationData) {
  const common = {
    name: values.name,
    payee: values.payee ?? null,
    categoryId: values.categoryId,
    expectedAmountMinor: values.expectedAmountMinor,
    dueDay: values.dueDay,
    startMonth: values.startMonth,
    endMonth: values.endMonth ?? null,
  };
  if (values.recurrence === 'every_n_months') {
    return { ...common, everyNMonths: values.everyNMonths };
  }
  if (values.recurrence === 'custom_months') return { ...common, months: values.months };
  return common;
}

const line = (path: string) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
  >
    <path d={path} />
  </svg>
);

export function ObligationsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { authedGet, authedSend } = useAuth();
  const { t } = useT();
  const [page, setPage] = useState<Load<PageData>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState<'bill' | 'loan' | 'installment' | null>(null);
  const [editing, setEditing] = useState(false);
  const [addingGroup, setAddingGroup] = useState(false);
  /** The one add button is open and shows what can be added. */
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const [obligations, categories] = await Promise.all([
        authedGet<ObligationsResponse>('/obligations'),
        authedGet<CategoriesResponse>('/categories'),
      ]);
      return { obligations, groups: categories.groups };
    })()
      .then((data) => active && setPage({ status: 'ready', data }))
      .catch(() => active && setPage({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [authedGet, attempt]);

  const reload = () => setAttempt((n) => n + 1);

  async function add(values: CreateObligationData) {
    await authedSend('POST', '/obligations', values);
    setAdding(null);
    reload();
  }

  async function addLine(groupId: string, values: CreateObligationData) {
    await authedSend('POST', '/obligations', { ...values, groupId });
    reload();
  }

  async function addGroup(name: string) {
    await authedSend('POST', '/obligations/groups', { name });
    setAddingGroup(false);
    reload();
  }

  async function renameGroup(id: string, name: string) {
    await authedSend('PATCH', `/obligations/groups/${id}`, { name });
    reload();
  }

  async function removeGroup(id: string) {
    await authedSend('DELETE', `/obligations/groups/${id}`);
    reload();
  }

  async function addLoan(values: CreateLoanData) {
    await authedSend('POST', '/obligations/loans', values);
    setAdding(null);
    reload();
  }

  async function addInstallment(values: CreateInstallmentData) {
    await authedSend('POST', '/obligations/installments', values);
    setAdding(null);
    reload();
  }

  async function editLoan(id: string, values: CreateLoanData) {
    // The payment and rate change with a rate change, so they are not sent.
    await authedSend('PATCH', `/obligations/${id}`, {
      name: values.name,
      payee: values.lender,
      loanType: values.loanType,
      principalMinor: values.principalMinor,
      categoryId: values.categoryId,
      dueDay: values.dueDay,
      startMonth: values.startMonth,
      endMonth: values.endMonth,
    });
    reload();
  }

  async function editInstallment(id: string, values: EditInstallmentData) {
    await authedSend('PATCH', `/obligations/${id}`, { ...values, payee: values.payee ?? null });
    reload();
  }

  async function changeRate(id: string, values: CreateRateChangeData) {
    await authedSend('POST', `/obligations/${id}/rate-changes`, values);
    reload();
  }

  async function addExtraPayment(id: string, values: CreateExtraPaymentData) {
    await authedSend('POST', `/obligations/${id}/extra-payments`, values);
    reload();
  }

  async function payOff(id: string, values: PayOffLoanData) {
    await authedSend('POST', `/obligations/${id}/payoff`, values);
    reload();
  }

  async function remove(id: string) {
    await authedSend('DELETE', `/obligations/${id}`);
    reload();
  }

  async function archive(id: string) {
    await authedSend('POST', `/obligations/${id}/archive`, {});
    reload();
  }

  async function edit(id: string, values: CreateObligationData) {
    await authedSend('PATCH', `/obligations/${id}`, updateBody(values));
    reload();
  }

  const busy = adding !== null || editing || addingGroup;
  const groups = page.status === 'ready' ? page.data.groups : [];
  // A bill made from one invoice does not repeat; it is found on its own month.
  const all = (page.status === 'ready' ? page.data.obligations.obligations : []).filter(
    (o) => !(o.fromInvoices && o.startMonth === o.endMonth),
  );
  const lineGroups = page.status === 'ready' ? page.data.obligations.groups : [];
  const standAlone = all.filter((o) => !o.groupId);

  const renderItem = (obligation: ObligationResponse) => (
    <ObligationItem
      key={obligation.id}
      obligation={obligation}
      groups={groups}
      locked={busy}
      onEditing={setEditing}
      onEdit={(values) => edit(obligation.id, values)}
      onEditLoan={(values) => editLoan(obligation.id, values)}
      onEditInstallment={(values) => editInstallment(obligation.id, values)}
      onRateChange={(values) => changeRate(obligation.id, values)}
      onExtraPayment={(values) => addExtraPayment(obligation.id, values)}
      onPayOff={(values) => payOff(obligation.id, values)}
      onDelete={() => remove(obligation.id)}
      onArchive={() => archive(obligation.id)}
    />
  );

  return (
    <section className={embedded ? '' : 'mx-auto max-w-md md:max-w-3xl p-4 md:p-6'}>
      {!embedded && (
        <>
          <PageHeader backTo="/bills?tab=due" backLabel={t('obl.back')} title={t('obl.title')} />
        </>
      )}
      <p className={`${embedded ? 'mt-4' : 'mt-1'} text-sm text-gray-600`}>{t('obl.intro')}</p>

      {page.status === 'loading' && (
        <p className="mt-6 text-gray-600" role="status">
          {t('home.loading')}
        </p>
      )}

      {page.status === 'error' && (
        <div role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          <p>
            <LoadErrorText message="obl.loadError" />
          </p>
          <button
            type="button"
            onClick={() => {
              setPage({ status: 'loading' });
              reload();
            }}
            className="mt-2 rounded-xl border border-red-300 px-3 py-1.5 hover:bg-red-100"
          >
            {t('home.tryAgain')}
          </button>
        </div>
      )}

      {page.status === 'ready' && (
        <>
          {adding === 'bill' && (
            <div className="mt-6 rounded-2xl border border-gray-200 bg-white shadow-sm p-4">
              <p className="mb-3 font-medium">{t('obl.addBill')}</p>
              <ObligationForm
                groups={groups}
                submitLabel={t('obl.saveBill')}
                onSave={add}
                onCancel={() => setAdding(null)}
              />
            </div>
          )}
          {adding === 'loan' && (
            <div className="mt-6 rounded-2xl border border-gray-200 bg-white shadow-sm p-4">
              <p className="mb-3 font-medium">{t('obl.addLoan')}</p>
              <LoanForm groups={groups} onSave={addLoan} onCancel={() => setAdding(null)} />
            </div>
          )}
          {adding === 'installment' && (
            <div className="mt-6 rounded-2xl border border-gray-200 bg-white shadow-sm p-4">
              <p className="mb-3 font-medium">{t('obl.addInstallment')}</p>
              <InstallmentForm
                groups={groups}
                onSave={addInstallment}
                onCancel={() => setAdding(null)}
              />
            </div>
          )}
          {adding === null && !addingGroup && (
            <div className="mt-4 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
              <button
                type="button"
                aria-expanded={choosing}
                disabled={editing}
                onClick={() => setChoosing(!choosing)}
                className="flex min-h-14 w-full items-center justify-between px-4 font-semibold text-emerald-700 disabled:opacity-50"
              >
                {t('obl.addOpen')}
                <Swap on={choosing} from={line('M12 5v14M5 12h14')} to={line('M5 12h14')} />
              </button>
              <Expand open={choosing}>
                {(
                  [
                    ['obl.addBill', () => setAdding('bill')],
                    ['obl.addLoan', () => setAdding('loan')],
                    ['obl.addInstallment', () => setAdding('installment')],
                    ['obl.addGroupBtn', () => setAddingGroup(true)],
                  ] as const
                ).map(([label, start]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={editing}
                    onClick={() => {
                      setChoosing(false);
                      start();
                    }}
                    className="flex min-h-12 w-full items-center border-t border-gray-100 px-4 text-left hover:bg-gray-50 disabled:opacity-50"
                  >
                    {t(label)}
                  </button>
                ))}
              </Expand>
            </div>
          )}

          {addingGroup && (
            <div className="mt-6 rounded-2xl border border-gray-200 bg-white shadow-sm p-4">
              <p className="mb-3 font-medium">{t('obl.addGroup')}</p>
              <GroupNameForm
                submitLabel={t('obl.saveGroup')}
                onSave={addGroup}
                onCancel={() => setAddingGroup(false)}
              />
            </div>
          )}

          {lineGroups.map((group) => (
            <ObligationGroupCard
              key={group.id}
              group={group}
              lines={all.filter((o) => o.groupId === group.id)}
              categoryGroups={groups}
              locked={busy}
              onBusy={setEditing}
              onAddLine={(values) => addLine(group.id, values)}
              onRename={(name) => renameGroup(group.id, name)}
              onDelete={() => removeGroup(group.id)}
            >
              {all.filter((o) => o.groupId === group.id).map(renderItem)}
            </ObligationGroupCard>
          ))}

          {all.length === 0 && lineGroups.length === 0 ? (
            <p className="mt-4 text-sm text-gray-600">{t('obl.empty')}</p>
          ) : (
            standAlone.length > 0 && (
              <ul className="mt-4 flex flex-col divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                {standAlone.map(renderItem)}
              </ul>
            )
          )}
        </>
      )}
    </section>
  );
}

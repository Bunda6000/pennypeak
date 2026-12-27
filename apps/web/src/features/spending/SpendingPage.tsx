import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { Tabs } from '../../components/Tabs';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { BillsTab } from '../obligations/BillsTab';
import { CategoriesTab } from './CategoriesTab';
import { TransactionsPage } from './TransactionsPage';

type Section = 'categories' | 'expenses' | 'bills';

const TABS: readonly { id: Section; label: MessageKey }[] = [
  { id: 'categories', label: 'spend.tab.categories' },
  { id: 'expenses', label: 'spend.tab.expenses' },
  { id: 'bills', label: 'spend.tab.bills' },
];

const SECTION_OF: Record<string, Section> = {
  expenses: 'expenses',
  bills: 'bills',
  pay: 'bills',
  recurring: 'bills',
};

/** Where the money goes: by category, one by one, and the bills (ADR-075). */
export function SpendingPage() {
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const section = SECTION_OF[params.get('tab') ?? ''] ?? 'categories';
  const [came, setCame] = useState<'left' | 'right' | null>(null);
  const order = (id: Section) => TABS.findIndex((tab) => tab.id === id);
  const only = params.get('category');

  return (
    <section className="mx-auto max-w-md p-4 md:max-w-3xl md:p-6 lg:max-w-4xl">
      <h1 className="font-display text-xl font-bold sm:text-2xl">{t('nav.spending')}</h1>
      <Tabs
        id="spending"
        label={t('nav.spending')}
        tabs={TABS.map(({ id, label }) => ({ id, label: t(label) }))}
        active={section}
        onChange={(next) => {
          if (next === section) return;
          setCame(order(next) > order(section) ? 'right' : 'left');
          setParams(next === 'categories' ? {} : { tab: next }, { replace: true });
        }}
      />
      <div
        key={section}
        id="spending-panel"
        role="tabpanel"
        aria-labelledby={`spending-tab-${section}`}
        className={came ? `pp-wipe-${came}` : ''}
      >
        {section === 'categories' && <CategoriesTab />}
        {section === 'expenses' && (
          <TransactionsPage key={only} embedded categoryId={only ?? undefined} />
        )}
        {section === 'bills' && <BillsTab />}
      </div>
    </section>
  );
}

/** Names the old Bills screen used in its address. */
const FROM_BILLS: Record<string, string> = {
  spent: 'expenses',
  paid: 'expenses',
  expenses: 'expenses',
  recurring: 'recurring',
};

/** Bills was a screen of its own; its addresses, also those in old notifications, still work. */
export function FromBills() {
  const [params] = useSearchParams();
  const next = new URLSearchParams(params);
  next.set('tab', FROM_BILLS[params.get('tab') ?? ''] ?? 'pay');
  return <Navigate to={`/spending?${next.toString()}`} replace />;
}

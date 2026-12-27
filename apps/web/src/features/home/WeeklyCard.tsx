import type { WeeklyCheckResponse, WeeklyResult } from '@pennypeak/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatDayMonth, localDay } from '../../format';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { WeeklySheet } from './WeeklySheet';

const DISMISSED = 'pp.weeklyOffer';
/** The day until which this week's question was skipped. */
const SKIPPED = 'pp.weeklySkip';

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Without storage the question comes back next time.
  }
}

const card = 'mt-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm';
const main =
  'mt-3 min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-semibold text-white shadow-sm hover:bg-emerald-800';
const quiet = 'mt-1 min-h-12 w-full text-sm font-medium text-gray-700';

/** The sum behind "You spent ... this week", row by row, so that it can be checked. */
function Working({ result }: { result: WeeklyResult }) {
  const { t } = useT();
  const minus = (amount: number) => `− ${formatMoney(amount)}`;
  const signed = (amount: number) => (amount < 0 ? minus(-amount) : `+ ${formatMoney(amount)}`);
  const rows: [string, string][] = [
    [t('week.had', { day: formatDayMonth(result.fromDay) }), formatMoney(result.openingMinor)],
  ];
  const add = (key: MessageKey, amount: number) =>
    amount !== 0 && rows.push([t(key), signed(amount)]);
  add('week.in', result.incomeMinor);
  add('week.other', result.otherMinor);
  add('week.aside', -result.goalsMinor);
  const bills = result.bills.reduce((sum, bill) => sum + bill.amountMinor, 0);
  if (bills > 0) {
    const names = result.bills.map((bill) => bill.name).join(', ');
    rows.push([t('week.billsPaid', { names }), minus(bills)]);
  }
  add(result.carryMinor > 0 ? 'week.toCome' : 'week.toLeave', -result.carryMinor);
  add('week.correction', result.correctionMinor);
  rows.push([t('week.now'), signed(-result.closingMinor)]);
  return (
    <dl className="mt-2 divide-y divide-gray-100 border-t border-gray-100 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3 py-1.5">
          <dt className="min-w-0 text-gray-600">{label}</dt>
          <dd className="shrink-0">{value}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-3 py-1.5 font-semibold">
        <dt>{t('week.spent')}</dt>
        <dd>{formatMoney(result.spentMinor ?? 0)}</dd>
      </div>
    </dl>
  );
}

/** Home's place for the weekly balance check (ADR-074): offer it, ask, or show the last week. */
export function WeeklyCard({ check, offer }: { check: WeeklyCheckResponse; offer: boolean }) {
  const { t } = useT();
  const today = localDay();
  const [params, setParams] = useSearchParams();
  // The Sunday notification opens the question itself.
  const [sheet, setSheet] = useState<'new' | 'change' | null>(
    params.get('check') === '1' && (check.due || !check.active) ? 'new' : null,
  );
  const [dismissed, setDismissed] = useState(() => stored(DISMISSED) !== null);
  const [skippedUntil, setSkippedUntil] = useState(() => stored(SKIPPED) ?? '');
  const { active, last, result } = check;
  const [open, setOpen] = useState(false);
  const showRows = open || last?.day === today;

  function close() {
    setSheet(null);
    if (params.has('check')) setParams({}, { replace: true });
  }
  function skip() {
    store(SKIPPED, check.nextOn);
    setSkippedUntil(check.nextOn);
    close();
  }

  const asking = check.due && skippedUntil <= today;
  let content = null;
  if (asking) {
    content = (
      <section aria-labelledby="week-ask" className={card}>
        <h2 id="week-ask" className="font-semibold">
          {t('week.title')}
        </h2>
        <p className="mt-1 text-sm text-gray-600">{t('week.askText')}</p>
        <button type="button" onClick={() => setSheet('new')} className={main}>
          {t('week.enter')}
        </button>
        <button type="button" onClick={skip} className={quiet}>
          {t('week.skip')}
        </button>
      </section>
    );
  } else if (active && result) {
    content = (
      <section aria-labelledby="week-result" className={card}>
        <h2 id="week-result" className="font-semibold">
          {result.spentMinor === null
            ? t('week.unknown')
            : t(last?.day === today ? 'week.youSpent' : 'week.youSpentTo', {
                amount: formatMoney(result.spentMinor),
                from: formatDayMonth(result.fromDay),
                to: formatDayMonth(result.day),
              })}
        </h2>
        {result.spentMinor === null ? (
          <p className="mt-1 text-sm text-gray-600">
            {t('week.unknownText', { amount: formatMoney(result.closingMinor) })}
          </p>
        ) : (
          showRows && <Working result={result} />
        )}
        <div className="flex gap-4">
          {!showRows && result.spentMinor !== null && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="min-h-12 text-sm font-medium text-emerald-700"
            >
              {t('week.how')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSheet('change')}
            className="min-h-12 text-sm font-medium text-emerald-700"
          >
            {t('week.change')}
          </button>
        </div>
      </section>
    );
  } else if (active) {
    content = (
      <section className={card}>
        <p className="font-semibold">{t('week.started')}</p>
        <p className="mt-1 text-sm text-gray-600">
          {t('week.startedText', { day: formatDayMonth(check.nextOn) })}
        </p>
      </section>
    );
  } else if (offer && !dismissed) {
    content = (
      <section aria-labelledby="week-offer" className={card}>
        <h2 id="week-offer" className="font-semibold">
          {t('week.offer')}
        </h2>
        <p className="mt-1 text-sm text-gray-600">{t('week.offerText')}</p>
        <button type="button" onClick={() => setSheet('new')} className={main}>
          {t('week.start')}
        </button>
        <button
          type="button"
          onClick={() => {
            store(DISMISSED, '1');
            setDismissed(true);
          }}
          className={quiet}
        >
          {t('country.later')}
        </button>
      </section>
    );
  }

  return (
    <>
      {content}
      {sheet && (
        <WeeklySheet
          check={check}
          change={sheet === 'change'}
          onClose={close}
          onSkip={sheet === 'new' && check.due ? skip : undefined}
        />
      )}
    </>
  );
}

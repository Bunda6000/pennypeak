import { byAttention, isHigh, MIN_COMPARE_DAY } from '@pennypeak/finance-engine';
import type { MonthSpendingResponse } from '@pennypeak/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { lastAnswer } from '../../api/lastAnswer';
import { formatDayMonth, localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { useAuth } from '../auth/AuthContext';
import { mostlyUnsorted, spentText, stateText } from '../spending/categoryState';
import { currentMonth } from '../spending/months';

/** Categories named on Home; more would be a list to read. */
const NAMED = 3;

/** Home's answer to "am I spending too much on something?" (ADR-075). Absent if it cannot load. */
export function AboveUsualCard({ version }: { version: number }) {
  const { authedGet } = useAuth();
  const { t, category: label } = useT();
  const path = `/spending?month=${currentMonth()}&today=${localDay()}`;
  const [data, setData] = useState(() => lastAnswer<MonthSpendingResponse>(path));
  useEffect(() => {
    let active = true;
    authedGet<MonthSpendingResponse>(path)
      .then((value) => active && setData(value))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authedGet, path, version]);

  if (!data || (data.everydayMinor === 0 && data.categories.length === 0)) return null;

  const sorted = byAttention(data.categories);
  const high = sorted.filter(isHigh);
  const comparable = data.usualFrom.length > 0;
  let title: string;
  let note = '';
  let rows = high;
  if (high.length > 0) {
    title = t('spend.above');
    if (high.length > NAMED) note = t('spend.moreHigh', { n: high.length - NAMED });
    else if (data.unsortedMinor > 0)
      note = t('spend.unsortedPart', { amount: formatMoney(data.unsortedMinor) });
    else if (comparable && data.day >= MIN_COMPARE_DAY) note = t('spend.nothingElse');
  } else if (mostlyUnsorted(data)) {
    title = t('spend.mostUnsorted');
    note = t('spend.mostUnsortedText', { amount: formatMoney(data.unsortedMinor) });
  } else if (!comparable || data.day < MIN_COMPARE_DAY) {
    // Without a comparison the amounts are still worth seeing.
    title = t('spend.whereTo');
    rows = sorted.filter((c) => c.spentMinor > 0);
    if (data.readyOn) note = t('spend.readyOn', { day: formatDayMonth(data.readyOn) });
    else if (comparable)
      note = t('spend.early', {
        day: formatDayMonth(`${data.month}-${String(MIN_COMPARE_DAY).padStart(2, '0')}`),
      });
  } else {
    title = t('spend.allUsual');
    note =
      data.unsortedMinor > 0
        ? t('spend.unsortedPart', { amount: formatMoney(data.unsortedMinor) })
        : t('spend.allUsualText');
  }

  return (
    <section
      aria-labelledby="above-title"
      className="mt-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm lg:mt-0"
    >
      <h2 id="above-title" className="font-display text-base font-semibold">
        {title}
      </h2>
      {rows.length > 0 && (
        <ul className="mt-1 divide-y divide-gray-100">
          {rows.slice(0, NAMED).map((c) => (
            <li key={c.categoryId}>
              <Link to={`/spending/${c.categoryId}`} className="block py-2.5">
                <span className="flex items-baseline justify-between gap-3 font-medium">
                  <span className="min-w-0 truncate">{label(c.categoryName)}</span>
                  <span className="shrink-0">{spentText(c, t)}</span>
                </span>
                {isHigh(c) && (
                  <span className="block text-sm font-medium text-amber-800">
                    {stateText(c, t, true)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="mt-1 text-sm text-gray-600">{note}</p>}
      <Link
        to="/spending"
        className="-mb-2 inline-flex min-h-12 items-center text-sm font-medium text-emerald-700"
      >
        {t('spend.seeAll')}
      </Link>
    </section>
  );
}

import type { HealthFactorKey, HealthScoreResponse, LeftToSpendResponse } from '@pennypeak/shared';
import { useDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
import { useT } from '../../i18n/translate';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { MessageKey } from '../../i18n/messages';
import { useAuth } from '../auth/AuthContext';
import { formatDayMonth, localDay } from '../../format';
import { formatMoney } from '../../money';
import { factorDetail, TIP_KEY } from './healthText';
import { HealthMedallion } from '../../components/HealthMedallion';

const FACTOR_KEY = {
  savings_rate: 'hs.savings_rate',
  spending_ratio: 'hs.spending_ratio',
  consistency: 'hs.consistency',
  goal_progress: 'hs.goal_progress',
  emergency_fund: 'hs.emergency_fund',
} as const satisfies Record<HealthFactorKey, MessageKey>;

const LABEL_KEY = {
  excellent: 'hs.excellent',
  good: 'hs.good',
  fair: 'hs.fair',
  needs_attention: 'hs.needs_attention',
} as const satisfies Record<NonNullable<HealthScoreResponse['label']>, MessageKey>;

/** What the score needs and what is already there, so "no score yet" is never a riddle. */
function NoScoreYet({ data }: { data: HealthScoreResponse }) {
  const { authedGet } = useAuth();
  const { t } = useT();
  const today = localDay();
  const path = `/summary/left-to-spend?month=${today.slice(0, 7)}&today=${today}`;
  const [left, setLeft] = useState(() => lastAnswer<LeftToSpendResponse>(path));
  useEffect(() => {
    let active = true;
    authedGet<LeftToSpendResponse>(path)
      .then((value) => active && setLeft(value))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authedGet, path, data]);

  const known = (yes: boolean) => t(yes ? 'ready.known' : 'ready.notYet');
  const rows = left
    ? [
        [t('ready.income'), known(left.incomeMinor > 0)],
        [t('ready.bills'), known(left.billsPaidMinor + left.billsToPayMinor > 0)],
        [
          t('ready.everyday'),
          left.spending?.known === 'about'
            ? t('ready.about')
            : known(left.spending?.known === 'exact'),
        ],
        [t('ready.savings'), formatMoney(data.savedMinor)],
      ]
    : [];
  return (
    <>
      <p className="mt-1 text-gray-600">
        {t('ready.score', { day: formatDayMonth(data.readyOn!) })}
      </p>
      <dl className="mt-3 divide-y divide-gray-100">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 py-2">
            <dt>{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** NM-51: the 0–100 score with every part and the numbers behind it. Quietly absent if it cannot load. */
export function HealthScoreCard() {
  const { authedGet } = useAuth();
  const { t } = useT();
  const [data, setData] = useState(() => lastAnswer<HealthScoreResponse>('/health-score'));

  const [version, setVersion] = useState(0);
  useDataChanged(useCallback(() => setVersion((n) => n + 1), []));

  useEffect(() => {
    let active = true;
    authedGet<HealthScoreResponse>('/health-score')
      .then((value) => active && setData(value))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authedGet, version]);

  if (!data) return null;
  if (data.score === null) {
    return (
      <section
        aria-label={t('hs.title')}
        className="mt-4 rounded-2xl border border-gray-200 bg-white shadow-sm p-4 text-sm"
      >
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold">{t('hs.title')}</h2>
            <p className="mt-1 text-gray-600">
              {t(data.readyOn ? 'ready.noScore' : 'hs.addIncome')}
            </p>
          </div>
          <HealthMedallion
            score={null}
            label={t(data.readyOn ? 'ready.noScore' : 'hs.addIncome')}
          />
        </div>
        {data.readyOn && <NoScoreYet data={data} />}
      </section>
    );
  }

  return (
    <section
      aria-label={t('hs.title')}
      className="mt-4 rounded-2xl border border-gray-200 bg-white shadow-sm p-4"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-semibold">{t('hs.title')}</h2>
          <p className="mt-1 text-sm text-gray-600">
            {t('hs.outOf', { label: t(LABEL_KEY[data.label!]) })}
          </p>
        </div>
        <HealthMedallion score={data.score} label={t('hs.scoreAria', { score: data.score })} />
      </div>

      {data.nextStep && (
        <div
          data-testid="next-step"
          className="mt-3 flex items-center gap-3 rounded-xl bg-emerald-50 p-3 text-sm"
        >
          <div className="flex-1">
            <p className="font-medium text-emerald-900">{t('hs.next')}</p>
            <p className="text-emerald-900">
              {t('hs.moveText', {
                amount: formatMoney(data.nextStep.amountMinor),
                points: '\u0000',
              })
                .split('\u0000')
                .flatMap((part, i) =>
                  i === 0
                    ? [part]
                    : [
                        <strong key="points">
                          {t(data.nextStep!.points === 1 ? 'hs.pointOne' : 'hs.pointMany', {
                            n: data.nextStep!.points,
                          })}
                        </strong>,
                        part,
                      ],
                )}
            </p>
          </div>
          <Link
            to="/goals"
            className="min-h-11 rounded-xl bg-emerald-700 shadow-sm hover:bg-emerald-800 px-3 py-2 font-medium whitespace-nowrap text-white"
          >
            {t('hs.openGoals')}
          </Link>
        </div>
      )}

      {data.improvements.length > 0 && (
        <div className="mt-2 text-sm">
          <p className="font-medium">{t('hs.improve')}</p>
          <ul className="mt-1 list-disc pl-5 text-gray-700">
            {data.improvements.map((f) => (
              <li key={f.key}>
                <strong>{t(FACTOR_KEY[f.key])}:</strong> {t(TIP_KEY[f.key])}
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-emerald-700">{t('hs.how')}</summary>
        <ul className="mt-2 flex flex-col gap-3">
          {data.factors.map((f) => (
            <li key={f.key}>
              <div className="flex justify-between">
                <span>
                  {t(FACTOR_KEY[f.key])}{' '}
                  <span className="text-gray-600">{t('hs.weight', { w: f.weight })}</span>
                </span>
                <span>{f.score}/100</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100">
                <div className="h-full bg-emerald-600" style={{ width: `${f.score}%` }} />
              </div>
              <p className="mt-1 text-gray-600">{factorDetail(f, t)}</p>
            </li>
          ))}
        </ul>
        <Link to="/goals" className="mt-3 inline-block text-emerald-700 underline">
          {t('hs.openSavings')}
        </Link>
      </details>
    </section>
  );
}

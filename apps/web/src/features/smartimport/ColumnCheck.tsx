import { useMemo, useState } from 'react';
import { useT } from '../../i18n/translate';
import { formatMoney } from '../../money';
import { type ColumnMap, readBankRows } from './bankStatement';
import { columnLetter } from './layout';

type Field = 'date' | 'description' | 'debit' | 'credit' | 'amount';

const FIELDS: { key: Field; label: string }[] = [
  { key: 'date', label: 'bank.col.date' },
  { key: 'description', label: 'bank.col.shop' },
  { key: 'debit', label: 'bank.col.out' },
  { key: 'credit', label: 'bank.col.in' },
  { key: 'amount', label: 'bank.col.amount' },
];

const select = 'mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm';

interface Props {
  rows: string[][];
  initial: ColumnMap;
  /** Said when the layout came from the AI, so the person knows to look twice. */
  fromAi: boolean;
  onConfirm: (map: ColumnMap) => void;
  onCancel: () => void;
}

/** Shows which column was read as what, with three lines as proof, and lets the person change it. */
export function ColumnCheck({ rows, initial, fromAi, onConfirm, onCancel }: Props) {
  const { t } = useT();
  const [map, setMap] = useState<ColumnMap>(initial);
  const [changing, setChanging] = useState(initial.date < 0 || initial.description < 0);
  const width = Math.min(80, Math.max(0, ...rows.slice(0, 50).map((r) => r.length)));

  const heading = (i: number) => {
    const text = rows
      .slice(Math.max(0, map.firstRow - 3), map.firstRow)
      .map((r) => (r[i] ?? '').trim())
      .filter((c) => c && c.length <= 30)
      .join(' ');
    return `${columnLetter(i)}${text ? ` · ${text}` : ''}`;
  };
  const used = useMemo(() => {
    const filled = new Set<number>();
    for (const r of rows.slice(map.firstRow, map.firstRow + 300))
      r.forEach((c, i) => c.trim() && filled.add(i));
    return [...filled].filter((i) => i < width).sort((a, b) => a - b);
  }, [rows, map.firstRow, width]);

  const preview = useMemo(
    () => (map.date >= 0 && map.description >= 0 ? readBankRows(rows, map, false).slice(0, 3) : []),
    [rows, map],
  );
  const total = useMemo(
    () => (map.date >= 0 && map.description >= 0 ? readBankRows(rows, map, false).length : 0),
    [rows, map],
  );
  const hasMoney = map.amount >= 0 || map.debit >= 0 || map.credit >= 0;
  const valid = map.date >= 0 && map.description >= 0 && hasMoney && total > 0;

  function set(key: Field, value: number) {
    setMap((m) => ({ ...m, [key]: value }));
  }

  return (
    <div className="mt-6 flex flex-col gap-4" data-testid="column-check">
      <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold">{t('bank.col.title')}</h2>
        <p className="mt-1 text-sm text-gray-600">
          {valid ? t('bank.col.found', { count: total }) : t('bank.col.pick')}
        </p>
        {fromAi && <p className="mt-1 text-sm text-gray-600">{t('bank.col.fromAi')}</p>}
        <ul className="mt-3 flex flex-col gap-2">
          {FIELDS.map(({ key, label }) => (
            <li key={key} className="text-sm">
              {changing ? (
                <label className="block">
                  <span className="text-gray-700">{t(label as 'bank.col.date')}</span>
                  <select
                    className={select}
                    value={map[key]}
                    onChange={(e) => set(key, Number(e.target.value))}
                  >
                    <option value={-1}>{t('bank.col.none')}</option>
                    {used.map((i) => (
                      <option key={i} value={i}>
                        {heading(i)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2">
                  <span className="text-gray-700">{t(label as 'bank.col.date')}</span>
                  <span className="font-semibold">
                    {map[key] >= 0 ? columnLetter(map[key]) : t('bank.col.none')}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {preview.length > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-600">
            {t('bank.col.preview')}
          </p>
          <ul className="mt-2 divide-y divide-gray-200 text-sm">
            {preview.map((r, i) => (
              <li key={i} className="flex gap-2 py-2">
                <span className="w-20 shrink-0 text-gray-600">{r.date}</span>
                <span className="min-w-0 flex-1 break-words">
                  {r.description || t('bank.person')}
                </span>
                <span className="font-semibold">{formatMoney(r.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <button
          type="button"
          disabled={!valid}
          onClick={() => onConfirm(map)}
          className="min-h-12 rounded-2xl bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {t('bank.col.ok')}
        </button>
        {!changing && (
          <button
            type="button"
            onClick={() => setChanging(true)}
            className="min-h-12 rounded-2xl border border-gray-300 bg-white px-5 text-sm font-semibold"
          >
            {t('bank.col.change')}
          </button>
        )}
        <button type="button" onClick={onCancel} className="text-sm text-gray-600 underline">
          {t('bank.col.cancel')}
        </button>
      </div>
    </div>
  );
}

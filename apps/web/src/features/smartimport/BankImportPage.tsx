import type {
  AiStatusResponse,
  ClassifyNamesResponse,
  CommitImportResponse,
  DetectLayoutResponse,
} from '@pennypeak/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { formatDay, localDay } from '../../format';
import { formatMoney } from '../../money';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import {
  type BankRow,
  type ColumnMap,
  detectColumns,
  hasNoSigns,
  PERSON_KEY,
  readBankRows,
} from './bankStatement';
import { CategorySelect } from './CategorySelect';
import { ColumnCheck } from './ColumnCheck';
import { describeColumns, mapFrom, rememberedLayout, rememberLayout } from './layout';
import { readStatementRows, UnsupportedStatementError } from './readStatement';
import { looksLikeCashWithdrawal } from './merchant';
import { mostSimilar } from './similarMerchant';
import { suggestCategory } from './suggestCategory';
import { useSmartData } from './useSmartData';

const primary =
  'min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50';
const field = 'mt-1 rounded-xl border border-gray-300 bg-white px-3 py-2';
const CHUNK = 400;

/** One question: every line of one merchant (and direction) gets the same answer. */
interface Group {
  id: string;
  key: string;
  type: 'expense' | 'income';
  label: string;
  rows: BankRow[];
}

const AI_CHOICE_KEY = 'pp.aiSuggest';
function readAiChoice(): boolean {
  try {
    return localStorage.getItem(AI_CHOICE_KEY) === '1';
  } catch {
    return false;
  }
}

const INCOME = 'income';
const SKIP = 'skip';

const sameColumns = (a: ColumnMap, b: ColumnMap) =>
  a.date === b.date &&
  a.description === b.description &&
  a.amount === b.amount &&
  a.debit === b.debit &&
  a.credit === b.credit;

export function BankImportPage() {
  const { authedGet, authedSend } = useAuth();
  const { t } = useT();
  const data = useSmartData();
  const [rows, setRows] = useState<BankRow[] | null>(null);
  const [needsSign, setNeedsSign] = useState(false);
  const [positiveIsSpending, setPositiveIsSpending] = useState(true);
  const [raw, setRaw] = useState<{
    rows: string[][];
    map: NonNullable<ReturnType<typeof detectColumns>>;
  } | null>(null);
  // A file read but not yet confirmed: the person checks which column is which (ADR-059).
  const [pending, setPending] = useState<{
    table: string[][];
    map: ColumnMap;
    fromAi: boolean;
  } | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  // The AI step (ADR-057): shown only when the API has a provider key, and only after opt-in.
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiOn, setAiOn] = useState(() => readAiChoice());
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<'failed' | 'none' | null>(null);
  const [aiPicks, setAiPicks] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    authedGet<AiStatusResponse>('/smart-import/ai-status')
      .then((status) => active && setAiAvailable(status.available))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authedGet]);
  const [result, setResult] = useState<CommitImportResponse | null>(null);
  // After saving only the sorted lines: how many entries went in and how many shops are left.
  const [partial, setPartial] = useState<{ saved: number; left: number } | null>(null);
  const today = localDay();

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setResult(null);
    setPartial(null);
    try {
      const table = await readStatementRows(file);
      const found = detectColumns(table);
      const remembered = found ? rememberedLayout(table, found.firstRow) : null;
      // A file laid out like one the person already confirmed goes straight on.
      if (found && remembered && sameColumns(found, remembered)) return accept(table, found);
      if (found) return setPending({ table, map: found, fromAi: false });
      // Unknown layout: the AI sees headings only, when the person allowed it; else they choose.
      let guess: ColumnMap | null = null;
      if (aiAvailable && aiOn) {
        try {
          const reply = await authedSend<DetectLayoutResponse>('POST', '/smart-import/layout', {
            columns: describeColumns(table),
          });
          if (reply.layout) guess = mapFrom(table, reply.layout);
        } catch {
          guess = null;
        }
      }
      setPending({
        table,
        map: guess ?? mapFrom(table, {}),
        fromAi: guess !== null,
      });
    } catch (err) {
      setError(err instanceof UnsupportedStatementError ? t('bank.errFormat') : t('bank.errRead'));
    }
  }

  /** Turns a confirmed layout into the lines to sort. */
  function accept(table: string[][], map: ColumnMap) {
    const parsed = readBankRows(table, map);
    if (parsed.length === 0) return setError(t('bank.errEmpty'));
    const unsigned = hasNoSigns(parsed);
    setPending(null);
    setRaw({ rows: table, map });
    setNeedsSign(unsigned);
    setPositiveIsSpending(true);
    setRows(unsigned ? readBankRows(table, map, true) : parsed);
    const days = parsed.map((r) => r.date).sort();
    setFrom(days[0]!);
    setTo(days[days.length - 1]! > today ? today : days[days.length - 1]!);
    setAnswers({});
  }

  function chooseSign(spending: boolean) {
    setPositiveIsSpending(spending);
    if (raw) setRows(readBankRows(raw.rows, raw.map, spending));
    setAnswers({});
  }

  const inPeriod = useMemo(
    () => (rows ?? []).filter((r) => r.date >= from && r.date <= to),
    [rows, from, to],
  );

  const groups = useMemo<Group[]>(() => {
    const byId = new Map<string, Group>();
    for (const row of inPeriod) {
      const type = row.amount < 0 ? 'expense' : 'income';
      const key = row.key || row.description.toLowerCase().slice(0, 40);
      const id = `${type}:${key}`;
      const group = byId.get(id) ?? {
        id,
        key,
        type,
        label: key === PERSON_KEY ? t('bank.person') : row.description.slice(0, 60),
        rows: [],
      };
      group.rows.push(row);
      byId.set(id, group);
    }
    return [...byId.values()].sort((a, b) => b.rows.length - a.rows.length);
  }, [inPeriod, t]);

  /**
   * What the app can say for a group before the person answers, and why: a rule it learned for
   * this very shop, an answer the person just gave to a similar name on this page, a rule for a
   * similar name, or a word in the name that says what the shop does ("cafe", "restaurant").
   * Money in is income by default.
   */
  const prefill = (group: Group): { value: string; why: string; word?: string } => {
    if (data.status !== 'ready') return { value: '', why: '' };
    const rule = data.rules.get(group.key);
    if (rule && rule.type === group.type)
      return { value: rule.type === 'income' ? INCOME : (rule.categoryId ?? ''), why: 'rule' };
    if (group.type === 'income') return { value: INCOME, why: '' };
    const given = mostSimilar(
      group.key,
      groups.filter(
        (g) =>
          g.id !== group.id &&
          g.type === group.type &&
          answers[g.id] !== undefined &&
          answers[g.id] !== SKIP &&
          answers[g.id] !== '',
      ),
      (g) => g.key,
    );
    if (given) return { value: answers[given.id]!, why: 'similar' };
    const near = mostSimilar(
      group.key,
      [...data.rules.values()].filter((r) => r.type === group.type && r.categoryId),
      (r) => r.key,
    );
    if (near?.categoryId) return { value: near.categoryId, why: 'similar' };
    const guess = suggestCategory(group.label, '', data.groups);
    if (guess) return { value: guess.categoryId, why: 'guess', word: guess.because };
    const picked = aiPicks[group.id];
    if (picked) return { value: picked, why: 'ai' };
    return { value: '', why: '' };
  };
  const answerOf = (group: Group) => answers[group.id] ?? prefill(group).value;
  /** Amber: still to answer. Blue: filled in by the app. Green: chosen by the person. */
  const toneOf = (group: Group): 'empty' | 'suggested' | 'set' =>
    answerOf(group) === '' ? 'empty' : answers[group.id] === undefined ? 'suggested' : 'set';
  /** The small note after the date: where an answer that the person has not touched came from. */
  const hint = (group: Group): string => {
    if (answers[group.id] !== undefined) return '';
    const p = prefill(group);
    if (p.why === 'rule') return ` · ${t('scan.remembered')}`;
    if (p.why === 'similar') return ` · ${t('bank.similar')}`;
    if (p.why === 'ai') return ` · ${t('bank.ai')}`;
    if (p.why === 'guess') return ` · ${t('bank.guess', { word: p.word ?? '' })}`;
    return '';
  };
  function chooseAi(on: boolean) {
    setAiOn(on);
    try {
      localStorage.setItem(AI_CHOICE_KEY, on ? '1' : '0');
    } catch {
      // The choice then lasts only until the page is left.
    }
  }

  async function askAi(unknown: Group[]) {
    setAiBusy(true);
    setAiNote(null);
    try {
      const names = [
        ...new Set(
          unknown
            .filter((g) => g.key !== PERSON_KEY)
            .map((g) => g.label.trim())
            .filter(Boolean),
        ),
      ].slice(0, 300);
      const reply = await authedSend<ClassifyNamesResponse>('POST', '/smart-import/classify', {
        names,
      });
      if (reply.failed) return setAiNote('failed');
      const byName = new Map(reply.suggestions.map((x) => [x.name, x.categoryId]));
      const picks: Record<string, string> = {};
      for (const g of unknown) {
        const id = byName.get(g.label.trim());
        if (id) picks[g.id] = id;
      }
      setAiPicks((before) => ({ ...before, ...picks }));
      setAiNote(Object.keys(picks).length === 0 ? 'none' : null);
    } catch {
      setAiNote('failed');
    } finally {
      setAiBusy(false);
    }
  }

  const open = groups.filter((g) => answerOf(g) === '');

  const toMinor = (amount: number) => Math.max(1, Math.abs(amount));

  async function save(onlySorted = false) {
    if (data.status !== 'ready') return;
    if (open.length > 0 && !onlySorted) {
      // Say what is missing and take the person to the first unanswered line.
      setTried(true);
      const field = document.getElementById(`g-${open[0]!.id}`);
      field?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      field?.focus({ preventScroll: true });
      return;
    }
    setSaving(true);
    setError(null);
    const expenses: object[] = [];
    const incomes: object[] = [];
    const rules: object[] = [];
    for (const group of groups) {
      const answer = answerOf(group);
      if (answer === SKIP || answer === '') continue;
      if (answer === INCOME) {
        for (const r of group.rows) {
          incomes.push({
            name: r.description.slice(0, 60) || group.label,
            amountMinor: toMinor(r.amount),
            receivedOn: r.date,
          });
        }
        if (remember && group.key.length >= 2) rules.push({ key: group.key, type: 'income' });
      } else {
        for (const r of group.rows) {
          expenses.push({
            categoryId: answer,
            amountMinor: toMinor(r.amount),
            occurredOn: r.date,
            note: r.description.slice(0, 200),
            ...(looksLikeCashWithdrawal(r.description) ? { kind: 'cash_withdrawal' } : {}),
          });
        }
        if (remember && group.key.length >= 2)
          rules.push({ key: group.key, type: 'expense', categoryId: answer });
      }
    }
    const total: CommitImportResponse = {
      expensesAdded: 0,
      incomesAdded: 0,
      skipped: 0,
      rulesSaved: 0,
    };
    try {
      let first = true;
      for (let i = 0; first || i < Math.max(expenses.length, incomes.length); i += CHUNK) {
        const part = await authedSend<CommitImportResponse>('POST', '/smart-import/commit', {
          expenses: expenses.slice(i, i + CHUNK),
          incomes: incomes.slice(i, i + CHUNK),
          rules: first ? rules.slice(0, 1000) : [],
        });
        total.expensesAdded += part.expensesAdded;
        total.incomesAdded += part.incomesAdded;
        total.skipped += part.skipped;
        total.rulesSaved += part.rulesSaved;
        first = false;
      }
      if (onlySorted) {
        // Keep only the lines that still need an answer; the saved and skipped ones are done.
        const handled = new Set(groups.filter((g) => answerOf(g) !== '').flatMap((g) => g.rows));
        const left = groups.filter((g) => answerOf(g) === '').length;
        setRows((before) => (before ?? []).filter((r) => !handled.has(r)));
        setAnswers((before) =>
          Object.fromEntries(
            Object.entries(before).filter(([id]) => open.some((g) => g.id === id)),
          ),
        );
        setNeedsSign(false);
        setTried(false);
        setPartial({ saved: total.expensesAdded + total.incomesAdded, left });
        return;
      }
      // The file's contents are dropped from memory now.
      setRows(null);
      setRaw(null);
      setAnswers({});
      setPartial(null);
      setResult(total);
    } catch {
      setError(t('bank.errSave'));
    } finally {
      setSaving(false);
    }
  }

  const spendingTotal = inPeriod.filter((r) => r.amount < 0).reduce((s, r) => s - r.amount, 0);
  const incomeTotal = inPeriod.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0);

  return (
    <section className="mx-auto max-w-md p-4 md:max-w-3xl md:p-6">
      <Link to="/bills?tab=expenses" className="text-sm text-emerald-700 underline">
        {t('exp.backBills')}
      </Link>
      <h1 className="mt-3 font-display text-xl font-bold sm:text-2xl">{t('bank.title')}</h1>
      <p className="mt-1 text-sm text-gray-600">{t('bank.privacy')}</p>

      {data.status === 'loading' && (
        <p className="mt-6 text-gray-600" role="status">
          {t('home.loading')}
        </p>
      )}
      {data.status === 'error' && (
        <p role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {t('scan.errLoad')}
        </p>
      )}

      {result && (
        <div
          role="status"
          className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900"
        >
          <p className="font-medium">
            {t('bank.done', { expenses: result.expensesAdded, incomes: result.incomesAdded })}
          </p>
          {result.skipped > 0 && (
            <p className="mt-1">{t('bank.doneSkipped', { n: result.skipped })}</p>
          )}
          <p className="mt-1">{t('bank.doneDiscarded')}</p>
          <Link
            to="/bills?tab=expenses"
            className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-emerald-700 px-4 text-white"
          >
            {t('scan.toBills')}
          </Link>
        </div>
      )}

      {data.status === 'ready' && !result && !rows && (
        <div className="mt-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <label htmlFor="bank-file" className="text-sm font-medium text-gray-700">
            {t('bank.choose')}
          </label>
          <input
            id="bank-file"
            type="file"
            accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv"
            onChange={(event) => void onFile(event.target.files?.[0])}
            className="mt-2 block w-full text-sm file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-emerald-700 file:px-4 file:text-white"
          />
          <p className="mt-3 text-xs text-gray-600">{t('bank.hint')}</p>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {pending && (
        <ColumnCheck
          rows={pending.table}
          initial={pending.map}
          fromAi={pending.fromAi}
          onCancel={() => setPending(null)}
          onConfirm={(map) => {
            rememberLayout(pending.table, map);
            accept(pending.table, map);
          }}
        />
      )}

      {data.status === 'ready' && rows && !result && !pending && (
        <div className="mt-6 flex flex-col gap-4">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-gray-800">{t('bank.period')}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="bank-from" className="block text-sm text-gray-700">
                  {t('bank.from')}
                </label>
                <input
                  id="bank-from"
                  type="date"
                  max={today}
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className={`${field} w-full`}
                />
              </div>
              <div>
                <label htmlFor="bank-to" className="block text-sm text-gray-700">
                  {t('bank.to')}
                </label>
                <input
                  id="bank-to"
                  type="date"
                  max={today}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className={`${field} w-full`}
                />
              </div>
            </div>

            {needsSign && (
              <fieldset className="mt-3">
                <legend className="text-sm text-gray-700">{t('bank.unsigned')}</legend>
                <label className="mt-1 flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="sign"
                    checked={positiveIsSpending}
                    onChange={() => chooseSign(true)}
                  />
                  {t('bank.unsignedSpending')}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="sign"
                    checked={!positiveIsSpending}
                    onChange={() => chooseSign(false)}
                  />
                  {t('bank.unsignedIncome')}
                </label>
              </fieldset>
            )}

            <p className="mt-3 text-sm text-gray-600">
              {t('bank.summary', {
                count: inPeriod.length,
                spending: formatMoney(spendingTotal),
                income: formatMoney(incomeTotal),
              })}
            </p>
          </div>

          {groups.length === 0 && <p className="text-sm text-gray-600">{t('bank.nothing')}</p>}

          {groups.length > 0 && (
            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <p className="text-sm font-medium text-gray-800">
                {open.length > 0 ? t('bank.questions', { n: open.length }) : t('bank.allAnswered')}
              </p>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700">
                {(
                  [
                    ['empty', 'bank.legendEmpty', 'bg-amber-500'],
                    ['suggested', 'bank.legendSuggested', 'bg-sky-500'],
                    ['set', 'bank.legendSet', 'bg-emerald-600'],
                  ] as const
                ).map(([tone, key, dot]) => (
                  <li key={tone} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className={`size-2.5 rounded-full ${dot}`} />
                    {t(key)}
                  </li>
                ))}
              </ul>
              {aiAvailable && (
                <div className="mt-3 rounded-xl border border-gray-200 p-3 text-sm">
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4"
                      checked={aiOn}
                      onChange={(e) => chooseAi(e.target.checked)}
                    />
                    <span>{t('bank.aiOptIn')}</span>
                  </label>
                  {aiOn && open.length > 0 && (
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={() => void askAi(open)}
                      className="mt-2 min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm disabled:opacity-50"
                    >
                      {aiBusy ? t('bank.aiRunning') : t('bank.aiRun', { n: open.length })}
                    </button>
                  )}
                  {aiNote && (
                    <p role="status" className="mt-2 text-amber-700">
                      {t(aiNote === 'failed' ? 'bank.aiFailed' : 'bank.aiNone')}
                    </p>
                  )}
                </div>
              )}
              {partial && (
                <p
                  role="status"
                  className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"
                >
                  {t('bank.partialDone', { saved: partial.saved, left: partial.left })}
                </p>
              )}
              <ul className="mt-3 divide-y divide-gray-100">
                {groups.map((group) => {
                  const total = group.rows.reduce((s, r) => s + Math.abs(r.amount), 0);
                  const first = group.rows[0]!;
                  return (
                    <li key={group.id} className="py-3">
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 break-words text-sm font-medium">{group.label}</p>
                        <p className="shrink-0 text-sm tabular-nums">
                          {group.type === 'income' ? '+' : '−'}
                          {formatMoney(total)}
                        </p>
                      </div>
                      <p className="text-xs text-gray-600">
                        {t('bank.lines', { n: group.rows.length })} · {formatDay(first.date)}
                        {hint(group)}
                      </p>
                      <label htmlFor={`g-${group.id}`} className="sr-only">
                        {t('bank.whatIs', { name: group.label })}
                      </label>
                      <div className="mt-2">
                        <CategorySelect
                          id={`g-${group.id}`}
                          groups={data.groups}
                          allGroups={data.allGroups}
                          onCreate={data.addCategory}
                          onCreateGroup={data.addGroup}
                          value={answerOf(group)}
                          tone={toneOf(group)}
                          onChange={(value) => setAnswers((a) => ({ ...a, [group.id]: value }))}
                          extra={[
                            ...(group.type === 'income'
                              ? [{ value: INCOME, label: t('bank.asIncome') }]
                              : []),
                            { value: SKIP, label: t('bank.skip') },
                          ]}
                          placeholder={t('bank.choose1')}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>

              <label className="mt-4 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                {t('bank.remember')}
              </label>
              {tried && open.length > 0 && (
                <p role="alert" className="mt-4 text-sm font-medium text-amber-700">
                  {t('bank.missing', { n: open.length })}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save()}
                  className={primary}
                >
                  {saving ? t('scan.saving') : t('bank.save')}
                </button>
                {open.length > 0 && open.length < groups.length && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void save(true)}
                    className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm"
                  >
                    {t('bank.savePartial', { n: groups.length - open.length })}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setRows(null);
                    setRaw(null);
                  }}
                  className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm"
                >
                  {t('scan.cancel')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

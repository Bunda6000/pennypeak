/**
 * Adding a backup to an account that already has data ("merge").
 *
 * Importing the same file twice, or a file that overlaps what the account already holds, must not
 * double anything. So every row of the file is compared with the rows the account has, and a row
 * the account already has is skipped. What counts as "the same row" is decided per table below,
 * from what a person would call the same thing: the same category name in the same group, the
 * same expense on the same day, the same bill for the same month.
 *
 * Identical rows are counted, not collapsed: two coffees of the same price on the same day are
 * two rows. If the account has one of them and the file has two, one is added, so afterwards the
 * account has as many as the file does, never fewer and never more.
 */
export type Row = Record<string, unknown>;

/** A date column is compared by its day, so a stored date and a full timestamp agree. */
function normalise(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'bigint') return value.toString();
  return String(value);
}

const name = (row: Row, column = 'name') => normalise(row[column]).trim().toLowerCase();
const same = (row: Row, columns: string[]) => columns.map((column) => normalise(row[column]));

/**
 * The key that says two rows of a table are the same. Columns that point at another row hold the
 * account's own row id by the time this is used (a matched parent keeps the account's id).
 */
const KEYS: Record<string, (row: Row) => unknown[]> = {
  categoryGroup: (row) => [name(row)],
  category: (row) => [normalise(row.groupId), name(row)],
  obligationGroup: (row) => [name(row)],
  obligation: (row) => [
    name(row),
    ...same(row, [
      'categoryId',
      'expectedAmountMinor',
      'dueDay',
      'recurrence',
      'startMonth',
      'kind',
    ]),
  ],
  transaction: (row) => same(row, ['occurredOn', 'amountMinor', 'categoryId', 'kind', 'note']),
  income: (row) => [
    name(row),
    ...same(row, ['amountMinor', 'recurrence', 'receivedOn', 'startMonth', 'endMonth', 'payDay']),
  ],
  bill: (row) => same(row, ['obligationId', 'periodMonth']),
  loanRateChange: (row) => same(row, ['obligationId', 'effectiveMonth']),
  loanExtraPayment: (row) => same(row, ['obligationId', 'paidOn', 'amountMinor', 'kind']),
  balanceCheckIn: (row) => same(row, ['month']),
  weeklyCheck: (row) => same(row, ['day']),
  weeklySplit: (row) => same(row, ['weeklyCheckId', 'categoryId']),
  savingsGoal: (row) => [name(row), ...same(row, ['kind'])],
  goalContribution: (row) => same(row, ['goalId', 'occurredOn', 'amountMinor', 'note']),
  merchantRule: (row) => same(row, ['key']),
  ideaExclusion: (row) => same(row, ['categoryId']),
  categoryLimit: (row) => same(row, ['categoryId']),
  ideaDismissal: (row) => same(row, ['ideaId']),
};

/** Settings that belong to the account are never replaced by the file's. */
export const KEEP_ACCOUNT_VALUES = ['coachSetting'];

export type MergeStep = { row: Row; existing?: Row };

/**
 * For each row of the file: the account's own row when it already has it, otherwise nothing, which
 * means the row is to be added. Rows are matched one to one, in order.
 */
export function planMerge(table: string, existing: Row[], incoming: Row[]): MergeStep[] {
  const key = KEYS[table];
  if (!key) throw new Error(`No merge rule for ${table}`);
  const pool = new Map<string, Row[]>();
  for (const row of existing) {
    const id = JSON.stringify(key(row));
    pool.set(id, [...(pool.get(id) ?? []), row]);
  }
  return incoming.map((row) => {
    const match = pool.get(JSON.stringify(key(row)))?.shift();
    return match ? { row, existing: match } : { row };
  });
}

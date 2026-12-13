import type { ExportResponse, IncomeResponse, TransactionResponse } from '@pennypeak/shared';

/** Spreadsheets run text that starts with these as a formula; a leading quote makes it plain text. */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: string | number | null): string {
  if (value === null) return '';
  let text = String(value);
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The byte order mark makes Excel read accents and Cyrillic correctly. */
const BOM = String.fromCharCode(0xfeff);

const money = (minor: number) => (minor / 100).toFixed(2);

function toCsv(rows: (string | number | null)[][]): string {
  return `${BOM}${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

export function transactionsCsv(data: ExportResponse): string {
  const rows: (string | number | null)[][] = [
    ['Date', 'Category', 'Amount', 'Currency', 'Type', 'Note'],
  ];
  for (const t of data.transactions as TransactionResponse[]) {
    rows.push([
      t.occurredOn,
      t.categoryName,
      money(t.amountMinor),
      data.currency,
      t.kind === 'cash_withdrawal' ? 'cash withdrawal' : 'expense',
      t.note,
    ]);
  }
  return toCsv(rows);
}

export function incomeCsv(data: ExportResponse): string {
  const rows: (string | number | null)[][] = [
    [
      'Name',
      'Amount',
      'Currency',
      'Repeats',
      'First month',
      'Last month',
      'Pay day',
      'Received on',
    ],
  ];
  for (const i of data.income as IncomeResponse[]) {
    rows.push([
      i.name,
      money(i.amountMinor),
      data.currency,
      i.recurrence === 'monthly' ? 'every month' : 'one time',
      i.startMonth,
      i.endMonth,
      i.payDay,
      i.receivedOn,
    ]);
  }
  return toCsv(rows);
}

/** Hands the text to the browser as a file download. */
export function downloadText(
  filename: string,
  text: string,
  type = 'text/csv;charset=utf-8',
): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

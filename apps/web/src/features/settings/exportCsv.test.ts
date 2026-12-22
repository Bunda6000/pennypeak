import type { ExportResponse } from '@pennypeak/shared';
import { describe, expect, it } from 'vitest';
import { incomeCsv, transactionsCsv } from './exportCsv';

const data: ExportResponse = {
  exportedAt: '2026-12-12T10:00:00.000Z',
  currency: 'EUR',
  transactions: [
    {
      id: '1',
      kind: 'expense',
      categoryId: 'c',
      categoryName: 'Groceries',
      amountMinor: 12345,
      occurredOn: '2026-12-01',
      note: 'Vero, "big" shop',
      billId: null,
    },
    {
      id: '2',
      kind: 'cash_withdrawal',
      categoryId: 'c',
      categoryName: 'Cash',
      amountMinor: 5000,
      occurredOn: '2026-11-30',
      note: '=HYPERLINK("http://x")',
      billId: null,
    },
  ],
  income: [
    {
      id: 'i',
      name: 'Salary',
      amountMinor: 120000,
      recurrence: 'monthly',
      receivedOn: null,
      startMonth: '2026-01',
      endMonth: null,
      payDay: 25,
    },
  ],
};

describe('exportCsv', () => {
  it('writes expenses with amounts in whole units, quoted notes and a byte order mark', () => {
    const lines = transactionsCsv(data)
      .replace(String.fromCharCode(0xfeff), '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe('Date,Category,Amount,Currency,Type,Note');
    expect(lines[1]).toBe('2026-12-01,Groceries,123.45,EUR,expense,"Vero, ""big"" shop"');
    expect(transactionsCsv(data).startsWith(String.fromCharCode(0xfeff))).toBe(true);
  });

  it('tags cash withdrawals and defuses text a spreadsheet would run as a formula', () => {
    const second = transactionsCsv(data).trim().split('\r\n')[2]!;
    expect(second).toContain('cash withdrawal');
    expect(second.endsWith(`"'=HYPERLINK(""http://x"")"`)).toBe(true);
  });

  it('writes income with its schedule', () => {
    const lines = incomeCsv(data).replace(String.fromCharCode(0xfeff), '').trim().split('\r\n');
    expect(lines[1]).toBe('Salary,1200.00,EUR,every month,2026-01,,25,');
  });
});

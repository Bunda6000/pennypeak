import { HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupFile,
  type BackupImportResponse,
  ErrorCode,
  isCountryCode,
} from '@pennypeak/shared';
import { ApiException } from '../common/api.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { KEEP_ACCOUNT_VALUES, planMerge } from './backup.merge.js';

/**
 * The tables a person owns, parents before children, so a restore never meets a missing parent.
 * Sign-in tokens, notification subscriptions, inbox emails and feedback are not data to carry
 * over: they belong to one place and are not part of "my money".
 */
export const BACKUP_TABLES = [
  'categoryGroup',
  'category',
  'obligationGroup',
  'obligation',
  'transaction',
  'income',
  'bill',
  'loanRateChange',
  'loanExtraPayment',
  'balanceCheckIn',
  'weeklyCheck',
  'weeklySplit',
  'savingsGoal',
  'goalContribution',
  'merchantRule',
  'coachSetting',
  'ideaExclusion',
  'categoryLimit',
  'ideaDismissal',
] as const;

/**
 * Columns that point at another backed-up row, and the table that row is in. Restore gives every
 * row a fresh id and rewrites these, because ids are unique across all accounts: a backup taken
 * from an account that still exists (or restored twice) would otherwise collide with its own rows.
 */
const REFERENCES: Partial<Record<(typeof BACKUP_TABLES)[number], Record<string, string>>> = {
  category: { groupId: 'categoryGroup' },
  obligation: { categoryId: 'category', groupId: 'obligationGroup' },
  transaction: { categoryId: 'category' },
  bill: { obligationId: 'obligation', transactionId: 'transaction' },
  loanRateChange: { obligationId: 'obligation' },
  loanExtraPayment: { obligationId: 'obligation' },
  weeklySplit: { weeklyCheckId: 'weeklyCheck', categoryId: 'category' },
  goalContribution: { goalId: 'savingsGoal' },
  merchantRule: { categoryId: 'category' },
  ideaExclusion: { categoryId: 'category' },
  categoryLimit: { categoryId: 'category' },
};

type Row = Record<string, unknown>;

interface Delegate {
  findMany(args: { where: { userId: string } }): Promise<Row[]>;
  createMany(args: { data: Row[] }): Promise<unknown>;
  deleteMany(args: { where: { userId: string } }): Promise<unknown>;
  count(args: { where: { userId: string } }): Promise<number>;
}

/**
 * A long history takes longer to write than the 5 seconds a transaction gets by default; running out
 * of time looked like an unreadable file.
 */
const IMPORT_TIME = { timeout: 30_000, maxWait: 10_000 };

/** Tables whose rows mean the account is already in use (the default categories do not count). */
const IN_USE_TABLES = [
  'transaction',
  'income',
  'obligation',
  'savingsGoal',
  'balanceCheckIn',
  'weeklyCheck',
];

@Injectable()
export class BackupService {
  constructor(private readonly prisma: PrismaService) {}

  async export(userId: string): Promise<BackupFile> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'Not found.');
    const tables: Record<string, Row[]> = {};
    for (const name of BACKUP_TABLES) {
      const rows = await this.delegate(this.prisma, name).findMany({ where: { userId } });
      tables[name] = rows.map(encodeRow);
    }
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      user: {
        baseCurrency: user.baseCurrency,
        country: user.country,
        locale: user.locale,
        navBar: user.navBar,
      },
      tables,
    };
  }

  /**
   * Restores a backup into an account that has nothing in it yet. Refusing a used account keeps
   * a stray import from mixing two people's histories or doubling an existing one.
   */
  async import(userId: string, backup: BackupFile): Promise<BackupImportResponse> {
    for (const name of IN_USE_TABLES) {
      if ((await this.delegate(this.prisma, name).count({ where: { userId } })) > 0) {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ErrorCode.Conflict,
          'This account already has data. Restore into an empty account.',
        );
      }
    }
    let rows = 0;
    try {
      await this.prisma.$transaction(async (tx) => {
        // The default categories made on first use are replaced by the backup's own.
        await this.delegate(tx, 'categoryGroup').deleteMany({ where: { userId } });
        await tx.user.update({
          where: { id: userId },
          data: {
            baseCurrency: backup.user.baseCurrency,
            ...(isCountryCode(backup.user.country) && { country: backup.user.country }),
            locale: backup.user.locale,
            navBar: backup.user.navBar,
            categoriesSeededAt: new Date(),
          },
        });
        const newIds = new Map<string, string>();
        for (const name of BACKUP_TABLES) {
          const data = (backup.tables[name] ?? []).map((row) =>
            renumber(name, { ...decodeRow(row), userId }, newIds),
          );
          if (data.length === 0) continue;
          await this.delegate(tx, name).createMany({ data });
          rows += data.length;
        }
      }, IMPORT_TIME);
    } catch {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.ValidationFailed,
        'This backup file cannot be read.',
      );
    }
    return { rows, skipped: 0 };
  }

  /**
   * Adds a backup to an account that already has data. What the account already has is kept as it
   * is and skipped; everything else is added (see backup.merge.ts). All or nothing: one bad row
   * leaves the account as it was.
   */
  async merge(userId: string, backup: BackupFile): Promise<BackupImportResponse> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'Not found.');
    // Amounts are stored as whole numbers of the account's currency: adding another currency's
    // numbers would silently turn euros into denars.
    if (backup.user.baseCurrency !== user.baseCurrency) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.ValidationFailed,
        `This backup is in ${backup.user.baseCurrency} and this account uses ${user.baseCurrency}, so they cannot be combined.`,
      );
    }
    let rows = 0;
    let skipped = 0;
    try {
      await this.prisma.$transaction(async (tx) => {
        // Without this, the default categories would be made again later, next to the file's.
        if (!user.categoriesSeededAt) {
          await tx.user.update({ where: { id: userId }, data: { categoriesSeededAt: new Date() } });
        }
        const newIds = new Map<string, string>();
        const usedTransactions = new Set<string>();
        for (const name of BACKUP_TABLES) {
          const incoming = backup.tables[name] ?? [];
          if (incoming.length === 0) continue;
          if (KEEP_ACCOUNT_VALUES.includes(name)) {
            skipped += incoming.length;
            continue;
          }
          const existing = await this.delegate(tx, name).findMany({ where: { userId } });
          if (name === 'bill') {
            for (const bill of existing) {
              if (typeof bill.transactionId === 'string') usedTransactions.add(bill.transactionId);
            }
          }
          const mapped = incoming.map((row) =>
            mapReferences(name, { ...decodeRow(row), userId }, newIds),
          );
          const data: Row[] = [];
          for (const step of planMerge(name, existing, mapped)) {
            const oldId = typeof step.row.id === 'string' ? step.row.id : undefined;
            if (step.existing) {
              // The account's own row stands in for the file's, so rows that hang off it follow.
              if (oldId && typeof step.existing.id === 'string') {
                newIds.set(`${name}:${oldId}`, step.existing.id);
              }
              skipped += 1;
              continue;
            }
            const row = { ...step.row };
            if (oldId) {
              row.id = randomUUID();
              newIds.set(`${name}:${oldId}`, row.id as string);
            }
            if (name === 'bill') {
              // One payment can settle one bill: if the account's own bill already uses it, this
              // bill is kept without the link rather than refused.
              const used = row.transactionId;
              if (typeof used === 'string' && usedTransactions.has(used)) row.transactionId = null;
              else if (typeof used === 'string') usedTransactions.add(used);
            }
            data.push(row);
          }
          if (data.length === 0) continue;
          await this.delegate(tx, name).createMany({ data });
          rows += data.length;
        }
      }, IMPORT_TIME);
    } catch {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.ValidationFailed,
        'This backup file cannot be read.',
      );
    }
    return { rows, skipped };
  }

  private delegate(client: unknown, name: string): Delegate {
    return (client as Record<string, Delegate>)[name] as Delegate;
  }
}

/** Points a row's references at the new ids of the rows they refer to. */
function mapReferences(table: string, row: Row, newIds: Map<string, string>): Row {
  const out: Row = { ...row };
  for (const [column, parent] of Object.entries(
    REFERENCES[table as keyof typeof REFERENCES] ?? {},
  )) {
    const old = out[column];
    // A reference to a row that is not in the file stays as it is and fails the database check.
    if (typeof old === 'string') out[column] = newIds.get(`${parent}:${old}`) ?? old;
  }
  return out;
}

function renumber(table: string, row: Row, newIds: Map<string, string>): Row {
  const out = mapReferences(table, row, newIds);
  if (typeof row.id === 'string') {
    const fresh = randomUUID();
    newIds.set(`${table}:${row.id}`, fresh);
    out.id = fresh;
  }
  return out;
}

function encodeRow(row: Row): Row {
  const out: Row = {};
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === 'bigint') out[key] = { $n: value.toString() };
    else if (value instanceof Date) out[key] = { $d: value.toISOString() };
    else out[key] = value;
  }
  return out;
}

function decodeRow(row: Row): Row {
  const out: Row = {};
  for (const [key, value] of Object.entries(row)) {
    if (isTag(value, '$n')) out[key] = BigInt(value.$n);
    else if (isTag(value, '$d')) out[key] = new Date(value.$d);
    else out[key] = value;
  }
  return out;
}

function isTag<K extends string>(value: unknown, key: K): value is Record<K, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).length === 1 &&
    typeof (value as Record<string, unknown>)[key] === 'string'
  );
}

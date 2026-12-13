import { HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupFile,
  type BackupImportResponse,
  ErrorCode,
} from '@pennypeak/shared';
import { ApiException } from '../common/api.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * The tables a person owns, parents before children, so a restore never meets a missing parent.
 * Sign-in tokens, notification subscriptions, forwarded emails and feedback are not data to carry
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
  'savingsGoal',
  'goalContribution',
  'merchantRule',
  'coachSetting',
  'ideaExclusion',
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
  goalContribution: { goalId: 'savingsGoal' },
  merchantRule: { categoryId: 'category' },
  ideaExclusion: { categoryId: 'category' },
};

type Row = Record<string, unknown>;

interface Delegate {
  findMany(args: { where: { userId: string } }): Promise<Row[]>;
  createMany(args: { data: Row[] }): Promise<unknown>;
  deleteMany(args: { where: { userId: string } }): Promise<unknown>;
  count(args: { where: { userId: string } }): Promise<number>;
}

/** Tables whose rows mean the account is already in use (the default categories do not count). */
const IN_USE_TABLES = ['transaction', 'income', 'obligation', 'savingsGoal', 'balanceCheckIn'];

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
      user: { baseCurrency: user.baseCurrency, locale: user.locale, navBar: user.navBar },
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
      });
    } catch {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.ValidationFailed,
        'This backup file cannot be read.',
      );
    }
    return { rows };
  }

  private delegate(client: unknown, name: string): Delegate {
    return (client as Record<string, Delegate>)[name] as Delegate;
  }
}

function renumber(table: string, row: Row, newIds: Map<string, string>): Row {
  const out: Row = { ...row };
  for (const [column, parent] of Object.entries(
    REFERENCES[table as keyof typeof REFERENCES] ?? {},
  )) {
    const old = out[column];
    // A reference to a row that is not in the file stays as it is and fails the database check.
    if (typeof old === 'string') out[column] = newIds.get(`${parent}:${old}`) ?? old;
  }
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

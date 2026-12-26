import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { PaidItem } from '@pennypeak/shared';
import type {
  InboxEmailRecord,
  InboxRepository,
  InboxStatus,
  InboxUndo,
  NewInboxEmail,
  ReadFields,
} from './inbox.repository.js';

const toDay = (value: string | null) => (value ? new Date(`${value}T00:00:00.000Z`) : null);
const day = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

interface Row {
  id: string;
  receivedAt: Date;
  fromAddress: string;
  subject: string;
  status: InboxStatus;
  kind: string;
  sender: string;
  amountMinor: bigint | null;
  foreignCurrency: string | null;
  foreignMinor: bigint | null;
  foreignRate: unknown;
  foreignRateDay: Date | null;
  dueDate: Date | null;
  paidOn: Date | null;
  dayOptions: string[];
  billType: string | null;
  reference: string | null;
  customerRef: string | null;
  hasInterest: boolean;
  paidItems: unknown;
  sourceId: string | null;
  unread: boolean;
  ai: string | null;
  obligationId: string | null;
  autoAppliedAt: Date | null;
  undo: unknown;
}

const readColumns = (email: ReadFields) => ({
  kind: email.kind,
  sender: email.sender,
  amountMinor: email.amountMinor,
  foreignCurrency: email.foreign?.currency ?? null,
  foreignMinor: email.foreign?.amountMinor ?? null,
  foreignRate: email.foreign?.rate ?? null,
  foreignRateDay: toDay(email.foreign?.rateDay ?? null),
  dueDate: toDay(email.dueDate),
  paidOn: toDay(email.paidOn),
  dayOptions: email.dayOptions,
  billType: email.billType,
  reference: email.reference,
  customerRef: email.customerRef,
  hasInterest: email.hasInterest,
  paidItems: email.paidItems as unknown as object,
});

function toRecord(row: Row): InboxEmailRecord {
  return {
    id: row.id,
    receivedAt: row.receivedAt.toISOString(),
    fromAddress: row.fromAddress,
    subject: row.subject,
    status: row.status,
    kind: row.kind as InboxEmailRecord['kind'],
    sender: row.sender,
    amountMinor: row.amountMinor === null ? null : Number(row.amountMinor),
    foreign:
      row.foreignCurrency && row.foreignMinor !== null
        ? {
            currency: row.foreignCurrency,
            amountMinor: Number(row.foreignMinor),
            rate: row.foreignRate === null ? null : Number(row.foreignRate),
            rateDay: day(row.foreignRateDay),
          }
        : null,
    dueDate: day(row.dueDate),
    paidOn: day(row.paidOn),
    dayOptions: row.dayOptions,
    billType: row.billType as InboxEmailRecord['billType'],
    reference: row.reference,
    customerRef: row.customerRef,
    hasInterest: row.hasInterest,
    paidItems: Array.isArray(row.paidItems) ? (row.paidItems as PaidItem[]) : [],
    sourceId: row.sourceId,
    unread: row.unread,
    ai: row.ai as InboxEmailRecord['ai'],
    obligationId: row.obligationId,
    undo: row.autoAppliedAt ? (row.undo as InboxUndo | null) : null,
  };
}

@Injectable()
export class PrismaInboxRepository implements InboxRepository {
  constructor(private readonly prisma: PrismaService) {}

  async tokenFor(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { inboxToken: true },
    });
    if (user?.inboxToken) return user.inboxToken;
    const token = randomBytes(8).toString('hex');
    // Only set when still empty, so two requests at once end up with the same token.
    await this.prisma.user.updateMany({
      where: { id: userId, inboxToken: null },
      data: { inboxToken: token },
    });
    const saved = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { inboxToken: true },
    });
    return saved.inboxToken!;
  }

  async renewToken(userId: string): Promise<string> {
    const token = randomBytes(8).toString('hex');
    await this.prisma.user.update({
      where: { id: userId },
      data: { inboxToken: token, inboxUsedAt: null },
    });
    return token;
  }

  async addressUsed(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { inboxUsedAt: true },
    });
    return Boolean(user?.inboxUsedAt);
  }

  async markAddressUsed(userId: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id: userId, inboxUsedAt: null },
      data: { inboxUsedAt: new Date() },
    });
  }

  async findUserIdByToken(token: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { inboxToken: token },
      select: { id: true },
    });
    return user?.id ?? null;
  }

  async create(userId: string, email: NewInboxEmail): Promise<InboxEmailRecord> {
    const row = await this.prisma.inboundEmail.create({
      data: {
        userId,
        fromAddress: email.fromAddress,
        subject: email.subject,
        sourceId: email.sourceId,
        unread: email.unread,
        ...readColumns(email),
      },
    });
    return toRecord(row as unknown as Row);
  }

  async hasSource(userId: string, sourceId: string): Promise<boolean> {
    return (await this.prisma.inboundEmail.count({ where: { userId, sourceId } })) > 0;
  }

  async saveAiAnswer(userId: string, id: string, read: ReadFields | null): Promise<void> {
    await this.prisma.inboundEmail.updateMany({
      where: { id, userId, status: 'pending' },
      data: read ? { ...readColumns(read), ai: 'read' } : { ai: 'nothing' },
    });
  }

  async existsSame(userId: string, email: NewInboxEmail, exceptId?: string): Promise<boolean> {
    const other = exceptId ? { id: { not: exceptId } } : {};
    // The same foreign amount can be converted at another day's rate.
    const amount = email.foreign
      ? { foreignCurrency: email.foreign.currency, foreignMinor: email.foreign.amountMinor }
      : { amountMinor: email.amountMinor, foreignCurrency: null };
    if (!email.reference && email.paidItems.length === 0) {
      // No number to go by: the same email read twice in a day (a repeated delivery or check).
      const again = await this.prisma.inboundEmail.findFirst({
        where: {
          ...other,
          userId,
          fromAddress: email.fromAddress,
          subject: email.subject,
          kind: email.kind,
          ...amount,
          dueDate: toDay(email.dueDate),
          paidOn: toDay(email.paidOn),
          receivedAt: { gt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
        select: { id: true },
      });
      return again !== null;
    }
    const found = await this.prisma.inboundEmail.findFirst({
      where: {
        ...other,
        userId,
        kind: email.kind,
        sender: email.sender,
        reference: email.reference,
        ...amount,
        paidOn: toDay(email.paidOn),
        status: { not: 'ignored' },
      },
      select: { id: true },
    });
    return found !== null;
  }

  async listPending(userId: string): Promise<InboxEmailRecord[]> {
    const rows = await this.prisma.inboundEmail.findMany({
      where: { userId, status: 'pending' },
      orderBy: [{ receivedAt: 'desc' }, { id: 'asc' }],
      take: 100,
    });
    return rows.map((r) => toRecord(r as unknown as Row));
  }

  async find(userId: string, id: string): Promise<InboxEmailRecord | null> {
    const row = await this.prisma.inboundEmail.findFirst({ where: { id, userId } });
    return row ? toRecord(row as unknown as Row) : null;
  }

  async finish(
    userId: string,
    id: string,
    status: 'applied' | 'ignored',
    obligationId: string | null,
    undo?: InboxUndo,
  ): Promise<boolean> {
    const result = await this.prisma.inboundEmail.updateMany({
      where: { id, userId, status: 'pending' },
      data: {
        status,
        obligationId,
        ...(undo && { autoAppliedAt: new Date(), undo: undo as unknown as object }),
      },
    });
    return result.count === 1;
  }

  async listAutomatic(userId: string, since: Date): Promise<InboxEmailRecord[]> {
    const rows = await this.prisma.inboundEmail.findMany({
      where: { userId, status: 'applied', autoAppliedAt: { gte: since } },
      orderBy: [{ autoAppliedAt: 'desc' }, { id: 'asc' }],
      take: 50,
    });
    return rows.map((r) => toRecord(r as unknown as Row));
  }

  async reopen(userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.inboundEmail.updateMany({
      where: { id, userId, status: 'applied', autoAppliedAt: { not: null } },
      data: {
        status: 'pending',
        obligationId: null,
        autoAppliedAt: null,
        undo: Prisma.DbNull,
      },
    });
    return result.count === 1;
  }

  async knownObligation(
    userId: string,
    sender: string,
    customerRef: string | null,
    fromAddress: string,
  ): Promise<string | null> {
    const row = await this.prisma.inboundEmail.findFirst({
      where: {
        userId,
        status: 'applied',
        obligationId: { not: null },
        ...(customerRef ? { sender, customerRef } : { fromAddress }),
      },
      orderBy: { receivedAt: 'desc' },
      select: { obligationId: true },
    });
    return row?.obligationId ?? null;
  }

  async senderHistory(userId: string, fromAddress: string) {
    const [applied, ignored] = await Promise.all([
      this.prisma.inboundEmail.count({ where: { userId, fromAddress, status: 'applied' } }),
      this.prisma.inboundEmail.count({ where: { userId, fromAddress, status: 'ignored' } }),
    ]);
    return { applied, ignored };
  }

  async deletePending(userId: string): Promise<void> {
    await this.prisma.inboundEmail.deleteMany({ where: { userId, status: 'pending' } });
  }

  async listTrusted(userId: string): Promise<string[]> {
    const rows = await this.prisma.trustedSender.findMany({
      where: { userId },
      orderBy: { fromAddress: 'asc' },
      select: { fromAddress: true },
    });
    return rows.map((r) => r.fromAddress);
  }

  async trust(userId: string, fromAddress: string): Promise<void> {
    await this.prisma.trustedSender.upsert({
      where: { userId_fromAddress: { userId, fromAddress } },
      create: { userId, fromAddress },
      update: {},
    });
  }

  async untrust(userId: string, fromAddress: string): Promise<void> {
    await this.prisma.trustedSender.deleteMany({ where: { userId, fromAddress } });
  }
}

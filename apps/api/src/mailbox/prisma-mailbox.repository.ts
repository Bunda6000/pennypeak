import { Injectable } from '@nestjs/common';
import type { MailboxProvider, MailboxStatus } from '@pennypeak/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import type { MailboxRecord, MailboxRepository, NewMailbox } from './mailbox.repository.js';

interface Row {
  id: string;
  userId: string;
  provider: string;
  email: string;
  refreshTokenEnc: string;
  status: string;
  syncedUntil: Date;
  lastSyncedAt: Date | null;
  createdAt: Date;
}

const toRecord = (row: Row): MailboxRecord => ({
  ...row,
  provider: row.provider as MailboxProvider,
  status: row.status as MailboxStatus,
});

@Injectable()
export class PrismaMailboxRepository implements MailboxRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(userId: string): Promise<MailboxRecord | null> {
    const row = await this.prisma.mailboxConnection.findUnique({ where: { userId } });
    return row ? toRecord(row) : null;
  }

  async save(userId: string, mailbox: NewMailbox): Promise<MailboxRecord> {
    const data = { ...mailbox, status: 'active', lastSyncedAt: null };
    const row = await this.prisma.mailboxConnection.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return toRecord(row);
  }

  async setStatus(userId: string, status: MailboxStatus): Promise<void> {
    await this.prisma.mailboxConnection.updateMany({ where: { userId }, data: { status } });
  }

  async setToken(userId: string, refreshTokenEnc: string): Promise<void> {
    await this.prisma.mailboxConnection.updateMany({
      where: { userId },
      data: { refreshTokenEnc },
    });
  }

  async markSynced(userId: string, syncedUntil: Date, at: Date): Promise<void> {
    await this.prisma.mailboxConnection.updateMany({
      where: { userId },
      data: { syncedUntil, lastSyncedAt: at },
    });
  }

  async remove(userId: string): Promise<void> {
    await this.prisma.mailboxConnection.deleteMany({ where: { userId } });
  }

  async listActiveUserIds(): Promise<string[]> {
    const rows = await this.prisma.mailboxConnection.findMany({
      where: { status: 'active' },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }
}

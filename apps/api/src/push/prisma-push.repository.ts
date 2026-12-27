import { Injectable } from '@nestjs/common';
import type { PushKinds } from '@pennypeak/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import type { PushRepository, StoredSubscription } from './push.repository.js';

const toStored = (row: {
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  language: string;
  timeZone: string;
}): StoredSubscription => ({
  userId: row.userId,
  endpoint: row.endpoint,
  p256dh: row.p256dh,
  auth: row.auth,
  language: row.language,
  timeZone: row.timeZone,
});

@Injectable()
export class PrismaPushRepository implements PushRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(userId: string, s: Omit<StoredSubscription, 'userId'>): Promise<void> {
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: s.endpoint },
      create: {
        userId,
        endpoint: s.endpoint,
        p256dh: s.p256dh,
        auth: s.auth,
        language: s.language,
        timeZone: s.timeZone,
      },
      update: {
        userId,
        p256dh: s.p256dh,
        auth: s.auth,
        language: s.language,
        timeZone: s.timeZone,
      },
    });
  }

  async remove(userId: string, endpoint: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  async removeEndpoint(endpoint: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint } });
  }

  async listForUser(userId: string): Promise<StoredSubscription[]> {
    const rows = await this.prisma.pushSubscription.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toStored);
  }

  async listAll(): Promise<StoredSubscription[]> {
    const rows = await this.prisma.pushSubscription.findMany({ orderBy: { createdAt: 'asc' } });
    return rows.map(toStored);
  }

  async kinds(userId: string): Promise<PushKinds> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        pushNewBills: true,
        pushDueSoon: true,
        pushCoachNotes: true,
        pushWeekly: true,
        pushLimits: true,
      },
    });
    return {
      newBills: user?.pushNewBills ?? false,
      dueSoon: user?.pushDueSoon ?? false,
      coachNotes: user?.pushCoachNotes ?? false,
      weekly: user?.pushWeekly ?? false,
      limits: user?.pushLimits ?? false,
    };
  }

  async wasNamed(userId: string, categoryId: string, month: string): Promise<boolean> {
    return (await this.prisma.categoryNotice.count({ where: { userId, categoryId, month } })) > 0;
  }

  async setNamed(userId: string, categoryId: string, month: string): Promise<void> {
    await this.prisma.categoryNotice.upsert({
      where: { userId_categoryId: { userId, categoryId } },
      create: { userId, categoryId, month },
      update: { month },
    });
  }

  async setKinds(userId: string, kinds: PushKinds): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id: userId },
      data: {
        pushNewBills: kinds.newBills,
        pushDueSoon: kinds.dueSoon,
        pushCoachNotes: kinds.coachNotes,
        ...(kinds.weekly === undefined ? {} : { pushWeekly: kinds.weekly }),
        ...(kinds.limits === undefined ? {} : { pushLimits: kinds.limits }),
      },
    });
  }
}

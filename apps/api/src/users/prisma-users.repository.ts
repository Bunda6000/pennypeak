import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { NewUser, User } from './user.entity.js';
import { DuplicateEmailError, type UsersRepository } from './users.repository.js';

const userFields = {
  id: true,
  email: true,
  passwordHash: true,
  displayName: true,
  baseCurrency: true,
  country: true,
  aiEmailBillsAt: true,
  navBar: true,
} as const;

@Injectable()
export class PrismaUsersRepository implements UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id }, select: userFields });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email }, select: userFields });
  }

  async listIds(): Promise<string[]> {
    const rows = await this.prisma.user.findMany({
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => r.id);
  }

  async setPasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { passwordHash } });
  }

  async setCurrency(id: string, currency: string): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { baseCurrency: currency } });
  }

  async setCountry(id: string, country: string): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { country } });
  }

  async setAiEmailBills(id: string, at: Date | null): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { aiEmailBillsAt: at } });
  }

  async setNavBar(id: string, items: string[]): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { navBar: items } });
  }

  async delete(id: string): Promise<void> {
    // deleteMany: a second request (double tap, retry) finds nothing and is not an error.
    await this.prisma.user.deleteMany({ where: { id } });
  }

  async create(user: NewUser): Promise<User> {
    try {
      return await this.prisma.user.create({ data: user, select: userFields });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DuplicateEmailError();
      }
      throw error;
    }
  }
}

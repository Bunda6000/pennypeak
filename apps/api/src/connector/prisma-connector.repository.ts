import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CONNECTOR_SCOPES, type ConnectorScope } from './connector.repository.js';
import type {
  CodeRecord,
  ConnectorRepository,
  GrantRecord,
  TokenHashes,
} from './connector.repository.js';

const toScope = (value: string): ConnectorScope =>
  CONNECTOR_SCOPES.find((s) => s === value) ?? 'read';

const toGrant = (row: {
  id: string;
  userId: string;
  clientId: string;
  clientName: string;
  scope: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}): GrantRecord => ({
  id: row.id,
  userId: row.userId,
  clientId: row.clientId,
  clientName: row.clientName,
  scope: toScope(row.scope),
  accessExpiresAt: row.accessExpiresAt,
  refreshExpiresAt: row.refreshExpiresAt,
  createdAt: row.createdAt,
  lastUsedAt: row.lastUsedAt,
  revokedAt: row.revokedAt,
});

@Injectable()
export class PrismaConnectorRepository implements ConnectorRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createCode(code: Parameters<ConnectorRepository['createCode']>[0]): Promise<void> {
    await this.prisma.connectorCode.create({
      data: {
        userId: code.userId,
        clientId: code.clientId,
        clientName: code.clientName,
        scope: code.scope,
        codeHash: code.codeHash,
        redirectUri: code.redirectUri,
        codeChallenge: code.codeChallenge,
        expiresAt: code.expiresAt,
      },
    });
  }

  async consumeCode(codeHash: string, now: Date): Promise<CodeRecord | null> {
    const claimed = await this.prisma.connectorCode.updateMany({
      where: { codeHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) return null;
    const row = await this.prisma.connectorCode.findUnique({ where: { codeHash } });
    if (!row) return null;
    return {
      id: row.id,
      userId: row.userId,
      clientId: row.clientId,
      clientName: row.clientName,
      scope: toScope(row.scope),
      redirectUri: row.redirectUri,
      codeChallenge: row.codeChallenge,
    };
  }

  async createGrant(
    userId: string,
    client: { id: string; name: string; scope: ConnectorScope },
    tokens: TokenHashes,
  ): Promise<void> {
    await this.prisma.connectorGrant.create({
      data: {
        userId,
        clientId: client.id,
        clientName: client.name,
        scope: client.scope,
        ...tokens,
      },
    });
  }

  async findGrantByAccessHash(hash: string): Promise<GrantRecord | null> {
    const row = await this.prisma.connectorGrant.findUnique({
      where: { accessHash: hash },
    });
    return row ? toGrant(row) : null;
  }

  async findGrantByRefreshHash(hash: string): Promise<GrantRecord | null> {
    const row = await this.prisma.connectorGrant.findUnique({
      where: { refreshHash: hash },
    });
    return row ? toGrant(row) : null;
  }

  async rotate(grantId: string, tokens: TokenHashes): Promise<void> {
    await this.prisma.connectorGrant.update({ where: { id: grantId }, data: tokens });
  }

  async touch(grantId: string, at: Date): Promise<void> {
    await this.prisma.connectorGrant.update({ where: { id: grantId }, data: { lastUsedAt: at } });
  }

  async listGrants(userId: string): Promise<GrantRecord[]> {
    const rows = await this.prisma.connectorGrant.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toGrant);
  }

  async revoke(userId: string, grantId: string, at: Date): Promise<boolean> {
    const result = await this.prisma.connectorGrant.updateMany({
      where: { id: grantId, userId, revokedAt: null },
      data: { revokedAt: at },
    });
    return result.count === 1;
  }

  async revokeAllForUser(userId: string, at: Date): Promise<void> {
    await this.prisma.connectorGrant.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: at },
    });
  }

  async deleteStale(before: Date): Promise<void> {
    await this.prisma.connectorCode.deleteMany({ where: { expiresAt: { lt: before } } });
    await this.prisma.connectorGrant.deleteMany({
      where: { OR: [{ revokedAt: { lt: before } }, { refreshExpiresAt: { lt: before } }] },
    });
  }
}

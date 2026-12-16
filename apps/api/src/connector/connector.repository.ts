/** What an app may do: read only, read and add, or full (also edit and delete). */
export type ConnectorScope = 'read' | 'write' | 'full';
export const CONNECTOR_SCOPES: readonly ConnectorScope[] = ['read', 'write', 'full'];

export const CONNECTOR_REPOSITORY = Symbol('CONNECTOR_REPOSITORY');

export interface CodeRecord {
  id: string;
  userId: string;
  clientId: string;
  clientName: string;
  scope: ConnectorScope;
  redirectUri: string;
  codeChallenge: string;
}

export interface GrantRecord {
  id: string;
  userId: string;
  clientId: string;
  clientName: string;
  scope: ConnectorScope;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export interface TokenHashes {
  accessHash: string;
  accessExpiresAt: Date;
  refreshHash: string;
  refreshExpiresAt: Date;
}

/** Storage for apps that connect to a person's data (ADR-062). Only hashes of secrets are kept. */
export interface ConnectorRepository {
  createCode(code: Omit<CodeRecord, 'id'> & { codeHash: string; expiresAt: Date }): Promise<void>;
  /** Marks the code used and returns it, only if it was unused and not expired. Atomic. */
  consumeCode(codeHash: string, now: Date): Promise<CodeRecord | null>;
  createGrant(
    userId: string,
    client: { id: string; name: string; scope: ConnectorScope },
    tokens: TokenHashes,
  ): Promise<void>;
  findGrantByAccessHash(hash: string): Promise<GrantRecord | null>;
  findGrantByRefreshHash(hash: string): Promise<GrantRecord | null>;
  rotate(grantId: string, tokens: TokenHashes): Promise<void>;
  touch(grantId: string, at: Date): Promise<void>;
  listGrants(userId: string): Promise<GrantRecord[]>;
  /** True when a grant of this user was revoked now. */
  revoke(userId: string, grantId: string, at: Date): Promise<boolean>;
  revokeAllForUser(userId: string, at: Date): Promise<void>;
  /** Deletes used or expired codes and long-revoked or expired grants. */
  deleteStale(before: Date): Promise<void>;
}

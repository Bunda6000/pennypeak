import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { CLIENT_REGISTRY, type ClientRegistry } from './client-registry.js';
import {
  CONNECTOR_REPOSITORY,
  CONNECTOR_SCOPES,
  type ConnectorRepository,
  type ConnectorScope,
  type GrantRecord,
  type TokenHashes,
} from './connector.repository.js';

export const ACCESS_TTL_MS = 60 * 60 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CODE_TTL_MS = 5 * 60 * 1000;
const TOUCH_EVERY_MS = 60 * 1000;
const STALE_DAYS = 7;
const MAX_REDIRECT_URIS = 10;

/** An OAuth error in the shape the protocol wants: `{ error, error_description }`. */
export class OAuthError extends Error {
  constructor(
    readonly error:
      | 'invalid_request'
      | 'invalid_client'
      | 'invalid_grant'
      | 'unsupported_grant_type'
      | 'invalid_redirect_uri'
      | 'invalid_client_metadata',
    description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

export interface RegisteredClient {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  token_endpoint_auth_method: 'none';
  grant_types: ['authorization_code', 'refresh_token'];
  response_types: ['code'];
}

export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: ConnectorScope;
}

export const hashSecret = (secret: string): string =>
  createHash('sha256').update(secret).digest('hex');

const newSecret = (): string => randomBytes(32).toString('base64url');

/** https, or plain http only for a program on the same computer (localhost). */
export function isAllowedRedirect(uri: string): boolean {
  try {
    const url = new URL(uri);
    if (url.hash) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Lets apps such as Claude and ChatGPT ask a person for access (ADR-062): read only, read and add, or full: OAuth 2.1
 * authorization code with PKCE (S256), apps register themselves, tokens are random and only their
 * hashes are stored.
 */
@Injectable()
export class ConnectorService {
  constructor(
    @Inject(CONNECTOR_REPOSITORY) private readonly repo: ConnectorRepository,
    private readonly clock: Clock,
    @Inject(CLIENT_REGISTRY) private readonly clients: ClientRegistry,
  ) {}

  async register(input: {
    client_name?: unknown;
    redirect_uris?: unknown;
  }): Promise<RegisteredClient> {
    const name = typeof input.client_name === 'string' ? input.client_name.trim() : '';
    const uris = input.redirect_uris;
    if (!name || name.length > 100) {
      throw new OAuthError(
        'invalid_client_metadata',
        'client_name is required (1 to 100 characters).',
      );
    }
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      uris.length > MAX_REDIRECT_URIS ||
      !uris.every((u) => typeof u === 'string' && isAllowedRedirect(u))
    ) {
      throw new OAuthError(
        'invalid_redirect_uri',
        'redirect_uris must be 1 to 10 https addresses.',
      );
    }
    const redirectUris = uris as string[];
    const clientId = this.clients.issue({ name, redirectUris });
    return {
      client_id: clientId,
      client_name: name,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }

  /** What the consent screen shows. The redirect address must be one the app registered. */
  async describeRequest(clientId: string, redirectUri: string): Promise<{ clientName: string }> {
    return { clientName: this.findClientFor(clientId, redirectUri).name };
  }

  /** The person pressed Allow: returns the address to send their browser to. */
  async approve(
    userId: string,
    input: {
      clientId: string;
      redirectUri: string;
      codeChallenge: string;
      codeChallengeMethod: string;
      /** What the person chose to allow. Missing means read only. */
      scope?: string;
      state?: string;
    },
  ): Promise<{ redirectTo: string }> {
    const client = this.findClientFor(input.clientId, input.redirectUri);
    const scope = CONNECTOR_SCOPES.find((s) => s === (input.scope ?? 'read'));
    if (!scope) throw new OAuthError('invalid_request', 'Unknown access level.');
    if (
      input.codeChallengeMethod !== 'S256' ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(input.codeChallenge)
    ) {
      throw new OAuthError('invalid_request', 'PKCE with code_challenge_method=S256 is required.');
    }
    const code = newSecret();
    await this.repo.createCode({
      userId,
      clientId: input.clientId,
      clientName: client.name,
      scope,
      redirectUri: input.redirectUri,
      codeChallenge: input.codeChallenge,
      codeHash: hashSecret(code),
      expiresAt: new Date(this.clock.now().getTime() + CODE_TTL_MS),
    });
    const url = new URL(input.redirectUri);
    url.searchParams.set('code', code);
    if (input.state) url.searchParams.set('state', input.state);
    return { redirectTo: url.toString() };
  }

  /** The token endpoint: swaps a code, or a refresh token, for a new token pair. */
  async token(params: Record<string, unknown>): Promise<TokenResponse> {
    const str = (key: string): string =>
      typeof params[key] === 'string' ? (params[key] as string) : '';
    const grantType = str('grant_type');
    if (grantType === 'authorization_code') return this.exchangeCode(str);
    if (grantType === 'refresh_token') return this.refresh(str);
    throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  }

  /** The grant behind an access token, or null when it is unknown, expired or revoked. */
  async authenticate(accessToken: string): Promise<GrantRecord | null> {
    const grant = await this.repo.findGrantByAccessHash(hashSecret(accessToken));
    const now = this.clock.now();
    if (!grant || grant.revokedAt || grant.accessExpiresAt <= now) return null;
    if (!grant.lastUsedAt || now.getTime() - grant.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
      await this.repo.touch(grant.id, now);
    }
    return grant;
  }

  listGrants(userId: string): Promise<GrantRecord[]> {
    return this.repo.listGrants(userId);
  }

  revoke(userId: string, grantId: string): Promise<boolean> {
    return this.repo.revoke(userId, grantId, this.clock.now());
  }

  revokeAllForUser(userId: string): Promise<void> {
    return this.repo.revokeAllForUser(userId, this.clock.now());
  }

  deleteStale(): Promise<void> {
    return this.repo.deleteStale(new Date(this.clock.now().getTime() - STALE_DAYS * 86_400_000));
  }

  private findClientFor(clientId: string, redirectUri: string) {
    const client = this.clients.verify(clientId);
    if (!client) throw new OAuthError('invalid_client', 'Unknown app.', 401);
    if (!client.redirectUris.includes(redirectUri)) {
      throw new OAuthError('invalid_redirect_uri', 'This address is not registered for the app.');
    }
    return client;
  }

  private async exchangeCode(str: (key: string) => string): Promise<TokenResponse> {
    const code = str('code');
    const verifier = str('code_verifier');
    if (!code || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
      throw new OAuthError('invalid_request', 'code and a valid code_verifier are required.');
    }
    const record = await this.repo.consumeCode(hashSecret(code), this.clock.now());
    if (!record) throw new OAuthError('invalid_grant', 'The code is wrong, used or expired.');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    if (
      record.clientId !== str('client_id') ||
      record.redirectUri !== str('redirect_uri') ||
      record.codeChallenge !== challenge
    ) {
      throw new OAuthError('invalid_grant', 'The code does not match this request.');
    }
    const { response, hashes } = this.mintTokens(record.scope);
    await this.repo.createGrant(
      record.userId,
      { id: record.clientId, name: record.clientName, scope: record.scope },
      hashes,
    );
    return response;
  }

  private async refresh(str: (key: string) => string): Promise<TokenResponse> {
    const token = str('refresh_token');
    const grant = token ? await this.repo.findGrantByRefreshHash(hashSecret(token)) : null;
    const now = this.clock.now();
    if (
      !grant ||
      grant.revokedAt ||
      grant.refreshExpiresAt <= now ||
      (str('client_id') && grant.clientId !== str('client_id'))
    ) {
      throw new OAuthError('invalid_grant', 'The refresh token is wrong, revoked or expired.');
    }
    const { response, hashes } = this.mintTokens(grant.scope);
    await this.repo.rotate(grant.id, hashes);
    return response;
  }

  private mintTokens(scope: ConnectorScope): { response: TokenResponse; hashes: TokenHashes } {
    const now = this.clock.now().getTime();
    const access = newSecret();
    const refresh = newSecret();
    return {
      response: {
        access_token: access,
        token_type: 'Bearer',
        expires_in: ACCESS_TTL_MS / 1000,
        refresh_token: refresh,
        scope,
      },
      hashes: {
        accessHash: hashSecret(access),
        accessExpiresAt: new Date(now + ACCESS_TTL_MS),
        refreshHash: hashSecret(refresh),
        refreshExpiresAt: new Date(now + REFRESH_TTL_MS),
      },
    };
  }
}

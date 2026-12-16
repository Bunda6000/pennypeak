import { createHmac, timingSafeEqual } from 'node:crypto';

export const CLIENT_REGISTRY = Symbol('CLIENT_REGISTRY');

export interface ClientInfo {
  name: string;
  redirectUris: string[];
}

/**
 * Apps register themselves (RFC 7591) without anyone being logged in. Instead of a table that
 * strangers could fill, the client id is a signed note of the app's name and return addresses:
 * only this server can make one, and nothing is stored (ADR-062).
 */
export class ClientRegistry {
  private readonly key: Buffer;

  constructor(secret: Uint8Array) {
    this.key = createHmac('sha256', secret).update('pennypeak-connector-client-v1').digest();
  }

  issue(info: ClientInfo): string {
    const body = Buffer.from(JSON.stringify([info.name, info.redirectUris])).toString('base64url');
    return `${body}.${this.sign(body)}`;
  }

  /** The app behind a client id, or null when it was not made by this server. */
  verify(clientId: string): ClientInfo | null {
    const [body, signature, extra] = clientId.split('.');
    if (!body || !signature || extra !== undefined || clientId.length > 4000) return null;
    const expected = Buffer.from(this.sign(body));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    try {
      const [name, redirectUris] = JSON.parse(Buffer.from(body, 'base64url').toString()) as [
        string,
        string[],
      ];
      return { name, redirectUris };
    } catch {
      return null;
    }
  }

  private sign(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }
}

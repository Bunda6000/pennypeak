import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/**
 * Encrypts refresh tokens (AES-256-GCM) and signs the short-lived `state` of the sign-in round trip.
 * The key comes from MAILBOX_TOKEN_KEY; without one the mailbox feature is off.
 */
export class TokenCipher {
  private readonly key: Buffer;

  constructor(secret: string) {
    this.key = createHash('sha256').update(secret).digest();
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): TokenCipher | null {
    const secret = env.MAILBOX_TOKEN_KEY?.trim();
    return secret && secret.length >= 32 ? new TokenCipher(secret) : null;
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), body].map((b) => b.toString('base64url')).join('.');
  }

  decrypt(sealed: string): string {
    const [iv, tag, body] = sealed.split('.').map((p) => Buffer.from(p, 'base64url'));
    if (!iv || !tag || !body) throw new Error('Malformed token.');
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  }

  /** A tamper-proof value that carries `userId` through the provider's sign-in and back. */
  signState(userId: string, expiresAt: number, days = 30): string {
    const payload = Buffer.from(JSON.stringify({ u: userId, e: expiresAt, d: days })).toString(
      'base64url',
    );
    return `${payload}.${this.mac(payload)}`;
  }

  /** The user id and look-back days inside a valid, unexpired state; null otherwise. */
  verifyState(state: string, now: number): { userId: string; days: number } | null {
    const [payload, mac] = state.split('.');
    if (!payload || !mac) return null;
    const expected = Buffer.from(this.mac(payload));
    const given = Buffer.from(mac);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
      const { u, e, d } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        u?: unknown;
        e?: unknown;
        d?: unknown;
      };
      if (typeof u !== 'string' || typeof e !== 'number' || e <= now) return null;
      return { userId: u, days: d === 90 ? 90 : 30 };
    } catch {
      return null;
    }
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.key).update(`state:${payload}`).digest('base64url');
  }
}

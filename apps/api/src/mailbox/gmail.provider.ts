import { Injectable } from '@nestjs/common';
import { htmlToText } from '../inbound-email/html-text.js';
import { isPdfName, MAX_PDF_BYTES } from '../inbound-email/pdf-text.js';
import { publicBase } from '../connector/connector.urls.js';
import { MailAccessRevoked, type MailMessage, type MailProvider } from './mail-provider.js';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
/** Read-only. Never gmail.modify, gmail.send or full mail access. */
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly openid email';
/** How many message ids are listed at most in one check (newest first), then read oldest first. */
const MAX_LISTED = 500;

interface TokenReply {
  access_token?: string;
  refresh_token?: string;
  error?: string;
}

interface Part {
  mimeType?: string;
  filename?: string;
  /** Attachments have an id instead of their data. */
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: Part[];
}

interface GmailMessage {
  internalDate?: string;
  payload?: Part & { headers?: { name: string; value: string }[] };
}

const decode = (data: string | undefined): string =>
  data ? Buffer.from(data, 'base64url').toString('utf8') : '';

/** The readable text of a message: plain text if there is any, else the HTML turned into text. */
export function bodyText(part: Part | undefined): string {
  if (!part) return '';
  const find = (p: Part, type: string): string => {
    if (p.mimeType === type && p.body?.data) return decode(p.body.data);
    for (const child of p.parts ?? []) {
      const found = find(child, type);
      if (found) return found;
    }
    return '';
  };
  const plain = find(part, 'text/plain');
  if (plain.trim()) return plain;
  const html = find(part, 'text/html');
  return html ? htmlToText(html) : '';
}

/** The PDF attachments in a message, also inside a forwarded one. */
export function pdfParts(part: Part | undefined): { fileName: string; id: string; size: number }[] {
  if (!part) return [];
  const own =
    part.body?.attachmentId && isPdfName(part.filename ?? '', part.mimeType ?? '')
      ? [{ fileName: part.filename ?? '', id: part.body.attachmentId, size: part.body.size ?? 0 }]
      : [];
  return [...own, ...(part.parts ?? []).flatMap(pdfParts)];
}

/** Gmail API (Google accounts). */
@Injectable()
export class GmailProvider implements MailProvider {
  readonly id = 'gmail' as const;

  constructor(
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly http: typeof fetch = fetch,
  ) {}

  configured(): boolean {
    return Boolean(this.env.GMAIL_CLIENT_ID?.trim() && this.env.GMAIL_CLIENT_SECRET?.trim());
  }

  redirectUri(): string {
    return `${publicBase(this.env)}/api/v1/mailbox/gmail/callback`;
  }

  authorizeUrl(state: string): string {
    const query = new URLSearchParams({
      client_id: this.env.GMAIL_CLIENT_ID ?? '',
      response_type: 'code',
      redirect_uri: this.redirectUri(),
      scope: SCOPE,
      state,
      access_type: 'offline',
      // Without this Google sends a refresh token only the very first time.
      prompt: 'consent',
      include_granted_scopes: 'false',
    });
    return `${AUTH}?${query}`;
  }

  async exchange(code: string): Promise<{ refreshToken: string; email: string }> {
    const token = await this.token({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri(),
    });
    if (!token.refresh_token || !token.access_token)
      throw new MailAccessRevoked('No refresh token.');
    const me = await this.get<{ emailAddress?: string }>(token.access_token, '/profile');
    return { refreshToken: token.refresh_token, email: me.emailAddress ?? '' };
  }

  async fetchSince(
    refreshToken: string,
    since: Date,
    limit: number,
  ): Promise<{ messages: MailMessage[]; refreshToken: string }> {
    const token = await this.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
    if (!token.access_token) throw new MailAccessRevoked('No access token.');
    const q = `after:${Math.floor(since.getTime() / 1000)} -category:promotions -category:social`;
    const ids: string[] = [];
    let page: string | undefined;
    do {
      const query = new URLSearchParams({ q, maxResults: '100', ...(page && { pageToken: page }) });
      const listed = await this.get<{ messages?: { id: string }[]; nextPageToken?: string }>(
        token.access_token,
        `/messages?${query}`,
      );
      ids.push(...(listed.messages ?? []).map((m) => m.id));
      page = listed.nextPageToken;
    } while (page && ids.length < MAX_LISTED);

    const accessToken = token.access_token;
    const messages: MailMessage[] = [];
    // Gmail lists newest first; read the oldest first so a long backlog is worked through in order.
    for (const id of ids.reverse().slice(0, limit)) {
      const m = await this.get<GmailMessage>(token.access_token, `/messages/${id}?format=full`);
      const header = (name: string) =>
        m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? '';
      messages.push({
        from: header('from'),
        subject: header('subject'),
        text: bodyText(m.payload),
        pdfs: pdfParts(m.payload).map((pdf) => ({
          fileName: pdf.fileName,
          load: async () => {
            if (pdf.size > MAX_PDF_BYTES) return null;
            const file = await this.get<{ data?: string }>(
              accessToken,
              `/messages/${id}/attachments/${encodeURIComponent(pdf.id)}`,
            );
            return file.data ? new Uint8Array(Buffer.from(file.data, 'base64url')) : null;
          },
        })),
        receivedAt: new Date(Number(m.internalDate ?? Date.now())),
      });
    }
    messages.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
    return { messages, refreshToken: token.refresh_token ?? refreshToken };
  }

  private async token(params: Record<string, string>): Promise<TokenReply> {
    const response = await this.http(TOKEN, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.env.GMAIL_CLIENT_ID ?? '',
        client_secret: this.env.GMAIL_CLIENT_SECRET ?? '',
        ...params,
      }),
    });
    const reply = (await response.json().catch(() => ({}))) as TokenReply;
    // invalid_grant: access was removed, or Google expired it (tokens of apps in testing last 7 days).
    if (!response.ok)
      throw new MailAccessRevoked(reply.error ?? `Token request failed (${response.status}).`);
    return reply;
  }

  private async get<T>(accessToken: string, path: string): Promise<T> {
    const response = await this.http(`${API}${path}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 401 || response.status === 403)
      throw new MailAccessRevoked('Access denied.');
    if (!response.ok) throw new Error(`Gmail request failed (${response.status}).`);
    return (await response.json()) as T;
  }
}

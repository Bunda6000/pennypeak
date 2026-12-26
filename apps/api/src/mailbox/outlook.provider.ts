import { Injectable } from '@nestjs/common';
import { publicBase } from '../connector/connector.urls.js';
import { type IncomingPdf, isPdfName, MAX_PDF_BYTES } from '../inbound-email/pdf-text.js';
import { MailAccessRevoked, type MailMessage, type MailProvider } from './mail-provider.js';

const AUTHORITY = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0';
/** Read-only. No Mail.ReadWrite, no Mail.Send. */
const SCOPE = 'offline_access User.Read Mail.Read';
const PAGE = 50;

interface TokenReply {
  access_token?: string;
  refresh_token?: string;
  error?: string;
}

interface GraphAttachment {
  id: string;
  name?: string | null;
  contentType?: string | null;
  size?: number;
}

interface GraphMessage {
  id: string;
  hasAttachments?: boolean;
  subject?: string | null;
  receivedDateTime: string;
  from?: { emailAddress?: { address?: string } };
  body?: { content?: string };
}

/** Microsoft Graph (Outlook.com, Microsoft 365). */
@Injectable()
export class OutlookProvider implements MailProvider {
  readonly id = 'outlook' as const;

  constructor(
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly http: typeof fetch = fetch,
  ) {}

  configured(): boolean {
    return Boolean(
      this.env.MICROSOFT_CLIENT_ID?.trim() && this.env.MICROSOFT_CLIENT_SECRET?.trim(),
    );
  }

  redirectUri(): string {
    return `${publicBase(this.env)}/api/v1/mailbox/outlook/callback`;
  }

  authorizeUrl(state: string): string {
    const query = new URLSearchParams({
      client_id: this.env.MICROSOFT_CLIENT_ID ?? '',
      response_type: 'code',
      redirect_uri: this.redirectUri(),
      response_mode: 'query',
      scope: SCOPE,
      state,
      prompt: 'select_account',
    });
    return `${AUTHORITY}/authorize?${query}`;
  }

  async exchange(code: string): Promise<{ refreshToken: string; email: string }> {
    const token = await this.token({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri(),
    });
    if (!token.refresh_token || !token.access_token)
      throw new MailAccessRevoked('No refresh token.');
    const me = await this.graph<{ mail?: string | null; userPrincipalName?: string }>(
      token.access_token,
      '/me?$select=mail,userPrincipalName',
    );
    return { refreshToken: token.refresh_token, email: me.mail || me.userPrincipalName || '' };
  }

  async fetchSince(
    refreshToken: string,
    since: Date,
    limit: number,
  ): Promise<{ messages: MailMessage[]; refreshToken: string }> {
    const token = await this.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
    if (!token.access_token) throw new MailAccessRevoked('No access token.');
    const messages: MailMessage[] = [];
    const filter = `receivedDateTime gt ${since.toISOString()}`;
    let next: string | null =
      `/me/messages?$filter=${encodeURIComponent(filter)}&$orderby=receivedDateTime asc` +
      `&$select=id,hasAttachments,subject,from,receivedDateTime,body&$top=${Math.min(PAGE, limit)}`;
    while (next && messages.length < limit) {
      const page: { value: GraphMessage[]; '@odata.nextLink'?: string } = await this.graph(
        token.access_token,
        next,
      );
      for (const m of page.value) {
        messages.push({
          from: m.from?.emailAddress?.address ?? '',
          subject: m.subject ?? '',
          text: m.body?.content ?? '',
          pdfs: m.hasAttachments ? await this.pdfsOf(token.access_token, m.id) : [],
          receivedAt: new Date(m.receivedDateTime),
        });
      }
      next = page['@odata.nextLink']?.replace(GRAPH, '') ?? null;
    }
    return {
      messages: messages.slice(0, limit),
      refreshToken: token.refresh_token ?? refreshToken,
    };
  }

  /** The PDFs attached to a message: their names now, the files only if they are opened. */
  private async pdfsOf(accessToken: string, messageId: string): Promise<IncomingPdf[]> {
    const path = `/me/messages/${encodeURIComponent(messageId)}/attachments`;
    const { value } = await this.graph<{ value: GraphAttachment[] }>(
      accessToken,
      `${path}?$select=id,name,contentType,size`,
    );
    return value
      .filter((a) => isPdfName(a.name ?? '', a.contentType ?? ''))
      .map((a) => ({
        fileName: a.name ?? '',
        load: async () => {
          if ((a.size ?? 0) > MAX_PDF_BYTES) return null;
          const file = await this.request(
            accessToken,
            `${path}/${encodeURIComponent(a.id)}/$value`,
          );
          return new Uint8Array(await file.arrayBuffer());
        },
      }));
  }

  private async token(params: Record<string, string>): Promise<TokenReply> {
    const response = await this.http(`${AUTHORITY}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.env.MICROSOFT_CLIENT_ID ?? '',
        client_secret: this.env.MICROSOFT_CLIENT_SECRET ?? '',
        scope: SCOPE,
        ...params,
      }),
    });
    const reply = (await response.json().catch(() => ({}))) as TokenReply;
    // invalid_grant: access was removed, the password changed or the token aged out.
    if (!response.ok)
      throw new MailAccessRevoked(reply.error ?? `Token request failed (${response.status}).`);
    return reply;
  }

  private async graph<T>(accessToken: string, path: string): Promise<T> {
    return (await (await this.request(accessToken, path)).json()) as T;
  }

  private async request(accessToken: string, path: string): Promise<Response> {
    const response = await this.http(`${GRAPH}${path}`, {
      headers: {
        authorization: `Bearer ${accessToken}`,
        prefer: 'outlook.body-content-type="text"',
      },
    });
    if (response.status === 401 || response.status === 403)
      throw new MailAccessRevoked('Access denied.');
    if (!response.ok) throw new Error(`Graph request failed (${response.status}).`);
    return response;
  }
}

import { createHmac, timingSafeEqual } from 'node:crypto';
import { type IncomingPdf, isPdfName, readLimited } from './pdf-text.js';

/**
 * Resend receives the mail sent to the bills addresses. Its webhook carries only who and what; the
 * text is fetched with the API key (https://resend.com/docs/webhooks/emails/received).
 */
const API = 'https://api.resend.com/emails/receiving';
/** An older call is refused, so a copied one cannot be sent again later. */
const MAX_AGE_SECONDS = 5 * 60;

export interface WebhookHeaders {
  id?: string;
  timestamp?: string;
  signature?: string;
}

/** Checks the signature (Svix: HMAC-SHA256 of "id.timestamp.body") over the body exactly as sent. */
export function isSignedByResend(
  body: Buffer,
  headers: WebhookHeaders,
  secret: string | undefined,
  nowSeconds: number,
): boolean {
  const { id, timestamp, signature } = headers;
  if (!secret || !id || !timestamp || !signature) return false;
  const key = Buffer.from(secret.trim().replace(/^whsec_/, ''), 'base64');
  if (key.length < 16) return false;
  const age = Math.abs(nowSeconds - Number(timestamp));
  if (!Number.isFinite(age) || age > MAX_AGE_SECONDS) return false;
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.`).update(body).digest();
  // The header can hold several signatures while the secret is being changed: "v1,abc v1,def".
  return signature.split(' ').some((part) => {
    const [version, value] = part.split(',');
    if (version !== 'v1' || !value) return false;
    const given = Buffer.from(value, 'base64');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export interface ReceivedEvent {
  emailId: string;
  /**
   * Every address the email was sent to. Mail that a provider forwards keeps the person's own
   * address in "to"; the bills address is then in "received_for".
   */
  recipients: string[];
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** Reads the webhook; null for events that are not a received email. */
export function readReceivedEvent(body: Buffer): ReceivedEvent | null {
  let event: { type?: unknown; data?: Record<string, unknown> };
  try {
    event = JSON.parse(body.toString('utf8')) as typeof event;
  } catch {
    return null;
  }
  const data = event?.data;
  if (event?.type !== 'email.received' || typeof data?.email_id !== 'string') return null;
  return {
    emailId: data.email_id,
    recipients: [
      ...strings(data.received_for),
      ...strings(data.to),
      ...strings(data.cc),
      ...strings(data.bcc),
    ],
  };
}

export interface ReceivedEmail {
  from: string;
  subject: string;
  text?: string;
  html?: string;
  pdfs: IncomingPdf[];
}

/** Resend deletes received mail after a while. */
export class ReceivedEmailGone extends Error {}

/** Fetches the text of a received email. Throws when it cannot, so that Resend tries again. */
export async function fetchReceivedEmail(
  emailId: string,
  apiKey: string,
  http: typeof fetch = fetch,
): Promise<ReceivedEmail> {
  const reply = await http(`${API}/${encodeURIComponent(emailId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (reply.status === 404) throw new ReceivedEmailGone('Resend answered 404');
  if (!reply.ok) throw new Error(`Resend answered ${reply.status}`);
  const email = (await reply.json()) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return {
    from: text(email.from) ?? '',
    subject: text(email.subject) ?? '',
    text: text(email.text),
    html: text(email.html),
    pdfs: pdfsOf(
      email.attachments,
      `${API}/${encodeURIComponent(emailId)}/attachments`,
      apiKey,
      http,
    ),
  };
}

/** The PDFs in the list of attachments. Each is fetched in two steps: its short-lived link, then the file. */
function pdfsOf(
  attachments: unknown,
  url: string,
  apiKey: string,
  http: typeof fetch,
): IncomingPdf[] {
  if (!Array.isArray(attachments)) return [];
  return (attachments as Record<string, unknown>[]).flatMap((attachment) => {
    const { id, filename, content_type: type } = attachment ?? {};
    const fileName = typeof filename === 'string' ? filename : '';
    if (typeof id !== 'string' || !isPdfName(fileName, typeof type === 'string' ? type : '')) {
      return [];
    }
    const load = async () => {
      const found = await http(`${url}/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10_000),
      });
      // Gone for good: asking again later would not help. Anything else throws, so Resend retries.
      if (found.status === 404) return null;
      if (!found.ok) throw new Error(`Resend answered ${found.status} for an attachment`);
      const { download_url: link } = (await found.json()) as { download_url?: unknown };
      if (typeof link !== 'string' || !link.startsWith('https://')) return null;
      // The link is signed by itself; the API key is not sent along.
      const file = await http(link, { signal: AbortSignal.timeout(20_000) });
      if (!file.ok) throw new Error(`Attachment download answered ${file.status}`);
      return readLimited(file);
    };
    return [{ fileName, load }];
  });
}

/** True when mail can really arrive: the address is only shown to people then. */
export function receivingReady(env: NodeJS.ProcessEnv): boolean {
  return Boolean((env.RESEND_API_KEY && env.RESEND_WEBHOOK_SECRET) || env.INBOUND_EMAIL_SECRET);
}

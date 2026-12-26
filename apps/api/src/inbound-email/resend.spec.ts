import { createHmac } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApp } from '../app.setup.js';
import { InboundEmailController } from './inbound-email.controller.js';
import { InboundEmailService } from './inbound-email.service.js';
import { fetchReceivedEmail, isSignedByResend, readReceivedEvent } from './resend.js';

const KEY = Buffer.from('a-test-key-that-is-long-enough');
const SECRET = `whsec_${KEY.toString('base64')}`;
const NOW = 1_800_000_000;

function sign(body: string, timestamp: number, key = KEY) {
  const mac = createHmac('sha256', key).update(`msg_1.${timestamp}.${body}`).digest('base64');
  return { id: 'msg_1', timestamp: String(timestamp), signature: `v1,b2xk v1,${mac}` };
}

const EVENT = JSON.stringify({
  type: 'email.received',
  data: {
    email_id: 'e-1',
    from: 'bills@water.test',
    to: ['me@gmail.com'],
    received_for: ['bills-abc12345@bills.example.com'],
    subject: 'Invoice',
  },
});

describe('isSignedByResend', () => {
  const body = Buffer.from(EVENT);
  it('accepts the right signature and refuses anything else', () => {
    const good = sign(EVENT, NOW);
    expect(isSignedByResend(body, good, SECRET, NOW)).toBe(true);
    expect(isSignedByResend(Buffer.from(`${EVENT} `), good, SECRET, NOW)).toBe(false);
    expect(isSignedByResend(body, good, SECRET, NOW + 600)).toBe(false);
    expect(isSignedByResend(body, good, undefined, NOW)).toBe(false);
    expect(isSignedByResend(body, good, 'whsec_', NOW)).toBe(false);
    expect(isSignedByResend(body, { ...good, signature: undefined }, SECRET, NOW)).toBe(false);
    const other = sign(EVENT, NOW, Buffer.from('some-other-key-of-the-same-size'));
    expect(isSignedByResend(body, other, SECRET, NOW)).toBe(false);
  });
});

describe('readReceivedEvent', () => {
  it('finds the bills address of forwarded mail, where "to" is the person', () => {
    expect(readReceivedEvent(Buffer.from(EVENT))).toEqual({
      emailId: 'e-1',
      recipients: ['bills-abc12345@bills.example.com', 'me@gmail.com'],
    });
  });
  it('ignores other events and broken bodies', () => {
    expect(readReceivedEvent(Buffer.from('{"type":"email.sent","data":{}}'))).toBeNull();
    expect(readReceivedEvent(Buffer.from('nope'))).toBeNull();
  });
});

describe('fetchReceivedEmail', () => {
  it('reads the email, and fails loudly so Resend tries again', async () => {
    const ok = vi.fn(async () =>
      Response.json({ from: 'a@b.test', subject: 'S', text: null, html: 'H' }),
    );
    expect(await fetchReceivedEmail('e/1', 'key', ok)).toEqual({
      from: 'a@b.test',
      subject: 'S',
      text: undefined,
      html: 'H',
      pdfs: [],
    });
    expect(ok).toHaveBeenCalledWith(
      'https://api.resend.com/emails/receiving/e%2F1',
      expect.objectContaining({ headers: { Authorization: 'Bearer key' } }),
    );
    await expect(
      fetchReceivedEmail('e', 'key', async () => new Response('', { status: 500 })),
    ).rejects.toThrow('500');
  });
});

describe('attachments of a received email', () => {
  const open = async (answers: Record<string, () => Response>) => {
    const asked: { url: string; headers: unknown }[] = [];
    const http = (async (input: RequestInfo | URL, init?: RequestInit) => {
      asked.push({ url: String(input), headers: init?.headers });
      const answer = Object.entries(answers).find(([end]) => String(input).endsWith(end));
      if (answer) return answer[1]();
      return Response.json({
        attachments: [
          { id: 'a1', filename: 'bill.pdf', content_type: 'application/pdf' },
          { id: 'a2', filename: 'logo.png', content_type: 'image/png' },
        ],
      });
    }) as typeof fetch;
    return { asked, pdfs: (await fetchReceivedEmail('e1', 'key', http)).pdfs };
  };
  const link = () => Response.json({ download_url: 'https://cdn.example/file' });

  it('downloads a PDF only when asked, without sending the key to the file server', async () => {
    const { asked, pdfs } = await open({ '/a1': link, '/file': () => new Response('%PDF-1') });
    expect(pdfs.map((p) => p.fileName)).toEqual(['bill.pdf']);
    expect(asked).toHaveLength(1);
    expect(Buffer.from((await pdfs[0]!.load())!).toString()).toBe('%PDF-1');
    expect(asked[2]).toEqual({ url: 'https://cdn.example/file', headers: undefined });
  });

  it('tries again later after an error, but not for a file that is gone or too big', async () => {
    const failed = await open({ '/a1': () => new Response('', { status: 500 }) });
    await expect(failed.pdfs[0]!.load()).rejects.toThrow('500');
    const gone = await open({ '/a1': () => new Response('', { status: 404 }) });
    expect(await gone.pdfs[0]!.load()).toBeNull();
    const big = await open({
      '/a1': link,
      '/file': () => new Response(new Uint8Array(6 * 1024 * 1024)),
    });
    expect(await big.pdfs[0]!.load()).toBeNull();
  });
});

describe('POST /inbound/resend', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await app?.close();
  });

  it('checks the signature over the body as sent, then files the email', async () => {
    vi.stubEnv('RESEND_API_KEY', 'key');
    vi.stubEnv('RESEND_WEBHOOK_SECRET', SECRET);
    const receive = vi.fn(async () => ({ accepted: true }));
    const module = await Test.createTestingModule({
      controllers: [InboundEmailController],
      providers: [{ provide: InboundEmailService, useValue: { receive } }],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;

    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
      String(input).startsWith('https://api.resend.com/')
        ? Response.json({ from: 'bills@water.test', subject: 'Invoice', text: 'Amount due: 5' })
        : realFetch(input, init),
    );
    const post = (headers: Record<string, string>) =>
      realFetch(`http://127.0.0.1:${port}/api/v1/inbound/resend`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: EVENT,
      });

    expect((await post({})).status).toBe(401);
    expect(receive).not.toHaveBeenCalled();
    const s = sign(EVENT, Math.floor(Date.now() / 1000));
    const reply = await post({
      'svix-id': s.id,
      'svix-timestamp': s.timestamp,
      'svix-signature': s.signature,
    });
    expect(reply.status).toBe(200);
    expect(receive).toHaveBeenCalledWith({
      to: 'bills-abc12345@bills.example.com',
      sourceId: 'e-1',
      from: 'bills@water.test',
      subject: 'Invoice',
      text: 'Amount due: 5',
      html: undefined,
      pdfs: [],
    });
  });
});

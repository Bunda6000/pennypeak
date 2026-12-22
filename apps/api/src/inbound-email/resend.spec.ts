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
      from: 'bills@water.test',
      subject: 'Invoice',
      text: 'Amount due: 5',
      html: undefined,
    });
  });
});

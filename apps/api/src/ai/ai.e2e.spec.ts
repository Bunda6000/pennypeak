import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureApp } from '../app.setup.js';
import { PrismaInboxRepository } from '../inbound-email/prisma-inbox.repository.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MERCHANT_CLASSIFIER } from '../smart-import/merchant-classifier.js';
import { EmailBillAi } from './email-bill-ai.js';

const EMAIL = 'person@ai-email-test.example';
const readEmailBill = vi.fn(async () => '{"type":"other"}');

describe('AI reading of bill emails, with the database', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let userId: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MERCHANT_CLASSIFIER)
      .useValue({ available: true, readEmailBill })
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.user.deleteMany({ where: { email: EMAIL } });
    const reply = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: EMAIL, password: 'correct-horse-battery', currency: 'MKD', country: 'MK' });
    token = reply.body.accessToken as string;
    userId = reply.body.user.id as string;
    expect(reply.body.user.aiEmailBills).toBe(false);
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: EMAIL } });
    await app.close();
  });

  it('keeps when the person agreed, and forgets it when they turn it off', async () => {
    const put = (on: unknown) =>
      request(app.getHttpServer())
        .put('/api/v1/me/ai-email-bills')
        .set('Authorization', `Bearer ${token}`)
        .send({ on });
    expect((await put(true)).body.aiEmailBills).toBe(true);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(row.aiEmailBillsAt).toBeInstanceOf(Date);
    expect((await put(false)).body.aiEmailBills).toBe(false);
    expect((await put('yes')).status).toBe(400);
  });

  it('stops at ten a day, also for many at once, and gives a failed one back', async () => {
    const ai = app.get(EmailBillAi);
    const ask = () =>
      ai.read(
        userId,
        { from: 'a@b.example', subject: 's', text: 't', pdfs: [] },
        { country: null, currency: 'MKD' },
      );
    readEmailBill.mockRejectedValueOnce(new Error('down'));
    expect(await ask()).toEqual({ result: 'failed' });
    const results = (await Promise.all(Array.from({ length: 12 }, ask))).map((a) => a.result);
    expect(results.filter((r) => r === 'nothing')).toHaveLength(10);
    expect(results.filter((r) => r === 'limit')).toHaveLength(2);
  });

  it('stores what AI read on the email', async () => {
    const inbox = new PrismaInboxRepository(prisma);
    const fields = {
      kind: 'invoice' as const,
      sender: 'generic',
      amountMinor: null,
      foreign: null,
      dueDate: null,
      paidOn: null,
      dayOptions: [],
      billType: null,
      reference: null,
      customerRef: null,
      hasInterest: false,
      paidItems: [],
    };
    const email = { ...fields, fromAddress: 'a@b.example', subject: 's' };
    const record = await inbox.create(userId, { ...email, sourceId: 'src-9', unread: true });
    expect(record).toMatchObject({ sourceId: 'src-9', unread: true, ai: null });
    expect(await inbox.hasSource(userId, 'src-9')).toBe(true);
    expect(await inbox.hasSource(userId, 'src-8')).toBe(false);
    const read = { ...fields, amountMinor: 117_025, dueDate: '2027-01-08' };
    await inbox.saveAiAnswer(userId, record.id, read);
    expect(await inbox.find(userId, record.id)).toMatchObject({ ...read, ai: 'read' });
    const same = { ...email, ...read, sourceId: null, unread: false };
    expect(await inbox.existsSame(userId, same)).toBe(true);
    expect(await inbox.existsSame(userId, same, record.id)).toBe(false);
  });
});

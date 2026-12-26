import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ErrorCode } from '@pennypeak/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureApp } from '../app.setup.js';
import { PrismaService } from '../prisma/prisma.service.js';

const DOMAIN = '@register-test.example';

// Needs a migrated PostgreSQL database (CI provides one). Skipped when DATABASE_URL is unset.
describe.skipIf(!process.env.DATABASE_URL)('POST /api/v1/auth/register', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: DOMAIN } } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: DOMAIN } } });
    await app.close();
  });

  const register = (body: object) =>
    request(app.getHttpServer()).post('/api/v1/auth/register').send(body);

  it('creates the user with a normalised email and a hashed password', async () => {
    const response = await register({
      email: ' Filip@Register-Test.example ',
      password: 'correct-horse-battery',
      displayName: 'Filip',
    }).expect(201);

    expect(response.body).toEqual({
      accessToken: expect.any(String),
      expiresIn: expect.any(Number),
      user: {
        id: expect.any(String),
        email: 'filip@register-test.example',
        displayName: 'Filip',
        currency: 'USD',
        country: null,
        aiEmailBills: false,
        navBar: [],
      },
    });
    const row = await prisma.user.findUniqueOrThrow({
      where: { email: 'filip@register-test.example' },
    });
    expect(row.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(row.baseCurrency).toBe('USD');
  });

  it('logs the new user in at once: a refresh cookie comes with the access token', async () => {
    const response = await register({
      email: 'cookie@register-test.example',
      password: 'correct-horse-battery',
    }).expect(201);

    const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
    expect(cookies.some((cookie) => cookie.includes('HttpOnly'))).toBe(true);
    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${response.body.accessToken}`)
      .expect(200);
    expect(me.body.email).toBe('cookie@register-test.example');
  });

  it('starts the account in the currency picked on the form', async () => {
    const response = await register({
      email: 'denar@register-test.example',
      password: 'correct-horse-battery',
      currency: 'MKD',
    }).expect(201);

    expect(response.body.user.currency).toBe('MKD');
    const row = await prisma.user.findUniqueOrThrow({
      where: { email: 'denar@register-test.example' },
    });
    expect(row.baseCurrency).toBe('MKD');
  });

  it('keeps the country picked on the form, and refuses one it does not know', async () => {
    const sent = (email: string, country: string) =>
      request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email, password: 'correct horse battery', country });
    const response = await sent('country@register-test.example', 'TR');
    expect(response.status).toBe(201);
    expect(response.body.user.country).toBe('TR');
    const token = response.body.accessToken as string;
    const moved = await request(app.getHttpServer())
      .put('/api/v1/me/country')
      .set('Authorization', `Bearer ${token}`)
      .send({ country: 'US' });
    expect(moved.body.country).toBe('US');
    expect(
      (await sent('country2@register-test.example', 'ZZ')).body.error.details.country,
    ).toBeDefined();
  });

  it('refuses a currency it does not know', async () => {
    const response = await register({
      email: 'odd@register-test.example',
      password: 'correct-horse-battery',
      currency: 'XYZ',
    }).expect(400);
    expect(response.body.error.details.currency).toBeDefined();
  });

  it('returns 409 for an existing email, ignoring letter case', async () => {
    await register({
      email: 'filip@register-test.example',
      password: 'correct-horse-battery',
    }).expect(201);
    const response = await register({
      email: 'FILIP@register-test.example',
      password: 'another-password-1',
    }).expect(409);

    expect(response.body.error.code).toBe(ErrorCode.EmailAlreadyRegistered);
    expect(response.body.error.details.email).toBeDefined();
  });

  it('returns 400 with one message per invalid field', async () => {
    const response = await register({ email: 'nope', password: 'short' }).expect(400);

    expect(response.body).toEqual({
      error: {
        code: ErrorCode.ValidationFailed,
        message: 'Some fields are invalid.',
        details: {
          email: 'Enter a valid email address',
          password: 'Password must be at least 10 characters',
        },
      },
    });
  });
});

import { generateKeyPairSync } from 'node:crypto';
import { Redis } from 'ioredis';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { pino } from 'pino';
import request from 'supertest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { connectDb, type Db } from '../src/db.js';

const API = '/api/identity';
const PHONE = '+919876543210';
const ADMIN = '+919999900001';
const env = {
  APP_ENV: 'development',
  IDENTITY_MONGO_URI: 'set-below',
  REDIS_URL: 'set-below',
  JWT_PRIVATE_KEY_B64: Buffer.from(
    generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  ).toString('base64'),
  OTP_PEPPER: 'x'.repeat(32),
  ADMIN_PHONES: ADMIN,
};

let containers: StartedTestContainer[] = [];
let db: Db;
let redis: Redis;
let app: Awaited<ReturnType<typeof createApp>>;
let lastSms = '';
let smsFails = false;

beforeAll(async () => {
  containers = await Promise.all([
    new GenericContainer('mongo:8').withExposedPorts(27017).start(),
    new GenericContainer('redis:8-alpine').withExposedPorts(6379).start(),
  ]);
  const [mongo, cache] = containers as [StartedTestContainer, StartedTestContainer];
  db = await connectDb(`mongodb://${mongo.getHost()}:${mongo.getMappedPort(27017)}/identity`);
  redis = new Redis(cache.getMappedPort(6379), cache.getHost());
  app = await createApp({
    config: loadConfig(env),
    db,
    redis,
    log: pino({ level: 'silent' }),
    sendSms: async (_phone, message) => {
      if (smsFails) throw new Error('down');
      lastSms = message;
    },
  });
});

afterAll(async () => {
  await db?.client.close();
  redis?.disconnect();
  await Promise.all(containers.map((c) => c.stop()));
});

beforeEach(async () => {
  smsFails = false;
  await Promise.all([redis.flushall(), db.users.deleteMany({}), db.sessions.deleteMany({})]);
});

const code = () => lastSms.slice(0, 6);
const cookieOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;

async function signIn(phone = PHONE) {
  await request(app).post(`${API}/auth/otp`).send({ phone }).expect(202);
  const res = await request(app).post(`${API}/auth/verify`).send({ phone, code: code() }).expect(200);
  return { token: res.body.accessToken as string, cookie: cookieOf(res), user: res.body.user };
}

describe('sign in', () => {
  it('issues a token that verifies against the published JWKS', async () => {
    const { token, user } = await signIn();
    const jwks = (await request(app).get(`${API}/.well-known/jwks.json`)).body;
    expect(jwks.keys[0]).not.toHaveProperty('d');
    const { payload } = await jwtVerify(token, createLocalJWKSet(jwks), { audience: 'jhatpat' });
    expect(payload).toMatchObject({ sub: user.id, role: 'CUSTOMER', phone: PHONE });
  });

  it('accepts a code only once, even for parallel requests', async () => {
    await request(app).post(`${API}/auth/otp`).send({ phone: PHONE });
    const tries = await Promise.all(
      Array.from({ length: 5 }, () => request(app).post(`${API}/auth/verify`).send({ phone: PHONE, code: code() })),
    );
    expect(tries.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('discards the code after five wrong guesses', async () => {
    await request(app).post(`${API}/auth/otp`).send({ phone: PHONE });
    const wrong = code() === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      await request(app).post(`${API}/auth/verify`).send({ phone: PHONE, code: wrong }).expect(400);
    }
    await request(app).post(`${API}/auth/verify`).send({ phone: PHONE, code: code() }).expect(400);
  });

  it('enforces the resend cooldown, and lifts it when the SMS fails', async () => {
    smsFails = true;
    await request(app).post(`${API}/auth/otp`).send({ phone: PHONE }).expect(502);
    smsFails = false;
    await request(app).post(`${API}/auth/otp`).send({ phone: PHONE }).expect(202);
    const res = await request(app).post(`${API}/auth/otp`).send({ phone: PHONE }).expect(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('limits codes per number, and lets many customers share an address', async () => {
    for (let i = 0; i < 7; i++) {
      await redis.del(`otp:cooldown:${PHONE}`);
      await request(app).post(`${API}/auth/otp`).send({ phone: PHONE }).expect(i < 6 ? 202 : 429);
    }
    for (let i = 0; i < 60; i++) {
      await request(app).post(`${API}/auth/otp`).send({ phone: `+9198000000${String(i).padStart(2, '0')}` }).expect(202);
    }
  });

  it('rejects invalid numbers', async () => {
    await request(app).post(`${API}/auth/otp`).send({ phone: '+911234567890' }).expect(400);
  });
});

describe('sessions', () => {
  const refresh = (cookie: string) => request(app).post(`${API}/auth/refresh`).set('cookie', cookie);

  it('rotates, tolerates a parallel refresh, and revokes on later reuse', async () => {
    const { cookie: first } = await signIn();
    const rotated = await refresh(first).expect(200);
    const second = cookieOf(rotated);
    expect(second).not.toBe(first);

    const parallel = await refresh(first).expect(200);
    expect(parallel.headers['set-cookie']).toBeUndefined();

    await db.sessions.updateMany({}, { $set: { rotatedAt: new Date(Date.now() - 60_000) } });
    await refresh(first).expect(401);
    await refresh(second).expect(401);
  });

  it('ends on logout', async () => {
    const { cookie } = await signIn();
    await request(app).post(`${API}/auth/logout`).set('cookie', cookie).expect(204);
    await refresh(cookie).expect(401);
  });
});

describe('profile', () => {
  const home = { label: 'Home', line1: 'B-12', line2: 'Sector 45', lat: 28.44, lng: 77.06 };

  it('needs a valid token', async () => {
    await request(app).get(`${API}/me`).expect(401);
    await request(app).get(`${API}/me`).set('authorization', 'Bearer nope').expect(401);
  });

  it('manages addresses and caps them at ten under concurrency', async () => {
    const { token } = await signIn();
    const auth = { authorization: `Bearer ${token}` };
    const results = await Promise.all(
      Array.from({ length: 13 }, () => request(app).post(`${API}/me/addresses`).set(auth).send(home)),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    const id = results.find((r) => r.status === 201)!.body.id;
    await request(app).put(`${API}/me/addresses/${id}`).set(auth).send({ ...home, label: 'Work' }).expect(200);
    await request(app).delete(`${API}/me/addresses/${id}`).set(auth).expect(204);
    const me = await request(app).get(`${API}/me`).set(auth).expect(200);
    expect(me.body.addresses).toHaveLength(9);
  });
});

describe('roles', () => {
  it('lets only admins change roles, and signs the user out', async () => {
    const customer = await signIn();
    const admin = await signIn(ADMIN);
    expect(admin.user.role).toBe('ADMIN');
    const change = (token: string) =>
      request(app)
        .put(`${API}/admin/users/role`)
        .set('authorization', `Bearer ${token}`)
        .send({ phone: PHONE, role: 'RIDER' });
    await change(customer.token).expect(403);
    await change(admin.token).expect(200);
    await request(app).post(`${API}/auth/refresh`).set('cookie', customer.cookie).expect(401);
    await redis.flushall();
    expect((await signIn()).user.role).toBe('RIDER');
  });
});

describe('configuration', () => {
  it('refuses development shortcuts in production', () => {
    expect(() => loadConfig({ ...env, APP_ENV: 'production', DEV_FIXED_OTP: '123456' })).toThrow(/DEV_FIXED_OTP/);
  });
});

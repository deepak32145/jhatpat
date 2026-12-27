import { randomUUID } from 'node:crypto';
import * as cookie from 'cookie';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import { ObjectId } from 'mongodb';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { z } from 'zod';
import type { Config } from './config.js';
import { ROLES, type Db, type UserDoc } from './db.js';
import { ApiError, unauthorized } from './errors.js';
import { createOtp } from './otp.js';
import { createSessions } from './sessions.js';
import type { SendSms } from './sms.js';
import { createTokens, type AccessClaims } from './tokens.js';

const BASE = '/api/identity';
const COOKIE = 'jp_refresh';
const MAX_ADDRESSES = 10;

const phone = z.string().regex(/^\+91[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number.');
const otpRequest = z.object({ phone });
const otpVerify = z.object({ phone, code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') });
const profile = z.object({ name: z.string().trim().min(1).max(60) });
const address = z.object({
  label: z.string().trim().min(1).max(20),
  line1: z.string().trim().min(1, 'Enter the flat or house number.').max(120),
  line2: z.string().trim().min(1, 'Enter the street or area.').max(160),
  landmark: z.string().trim().max(120).default(''),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
const roleChange = z.object({ phone, role: z.enum(ROLES) });

const publicUser = (u: UserDoc) => ({
  id: u._id.toHexString(),
  phone: u.phone,
  name: u.name,
  role: u.role,
  addresses: u.addresses,
});

export interface AppDeps {
  config: Config;
  db: Db;
  redis: Redis;
  sendSms: SendSms;
  log: Logger;
}

export async function createApp({ config, db, redis, sendSms, log }: AppDeps) {
  const tokens = await createTokens(config);
  const sessions = createSessions(db, config);
  const otp = createOtp(redis, config, sendSms);

  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  const duration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration',
    labelNames: ['method', 'route', 'status'],
    registers: [registry],
  });

  const app = express();
  // The gateway overwrites X-Forwarded-For with the real client address, so exactly one hop is trusted.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    pinoHttp({
      logger: log,
      genReqId: (req) => (req.headers['x-request-id'] as string | undefined) ?? randomUUID(),
      autoLogging: { ignore: (req) => /^\/(health|metrics)/.test(req.url ?? '') },
      serializers: {
        req: (r: { id: string; method: string; url: string }) => ({ id: r.id, method: r.method, url: r.url }),
        res: (r: { statusCode: number }) => ({ statusCode: r.statusCode }),
      },
    }),
  );
  app.use((req, res, next) => {
    const stop = duration.startTimer();
    res.on('finish', () => stop({ method: req.method, route: req.route?.path ?? 'unmatched', status: res.statusCode }));
    next();
  });
  app.use(express.json({ limit: '20kb' }));

  const signedIn = async (req: Request): Promise<AccessClaims> => {
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthorized();
    return tokens.verify(token);
  };

  const currentUser = async (req: Request): Promise<UserDoc> => {
    const { userId } = await signedIn(req);
    const user = await db.users.findOne({ _id: new ObjectId(userId) });
    if (!user) throw unauthorized();
    return user;
  };

  const setCookie = (res: Response, value: string, maxAge: number) =>
    res.setHeader(
      'set-cookie',
      cookie.serialize(COOKIE, value, {
        httpOnly: true,
        secure: config.COOKIE_SECURE,
        sameSite: 'strict',
        path: `${BASE}/auth`,
        maxAge,
      }),
    );
  const readCookie = (req: Request) => cookie.parse(req.headers.cookie ?? '')[COOKIE];

  app.get('/health/live', (_req, res) => void res.json({ status: 'UP' }));
  app.get('/health/ready', async (_req, res) => {
    try {
      await Promise.all([db.client.db().command({ ping: 1 }), redis.ping()]);
      res.json({ status: 'UP' });
    } catch {
      res.status(503).json({ status: 'DOWN' });
    }
  });
  app.get('/metrics', async (_req, res) => void res.type(registry.contentType).send(await registry.metrics()));

  const api = express.Router();
  app.use(BASE, api);

  api.get('/.well-known/jwks.json', (_req, res) => {
    res.set('cache-control', 'public, max-age=300').json(tokens.jwks);
  });

  api.post('/auth/otp', async (req, res) => {
    const body = otpRequest.parse(req.body);
    res.status(202).json(await otp.request(body.phone, req.ip ?? 'unknown'));
  });

  api.post('/auth/verify', async (req, res) => {
    const body = otpVerify.parse(req.body);
    await otp.verify(body.phone, body.code, req.ip ?? 'unknown');

    const granted = config.ADMIN_PHONES.includes(body.phone)
      ? ('ADMIN' as const)
      : config.RIDER_PHONES.includes(body.phone)
        ? ('RIDER' as const)
        : null;
    const user = await db.users.findOneAndUpdate(
      { phone: body.phone },
      {
        ...(granted ? { $set: { role: granted } } : {}),
        $setOnInsert: { name: '', addresses: [], createdAt: new Date(), ...(granted ? {} : { role: 'CUSTOMER' as const }) },
      },
      { upsert: true, returnDocument: 'after' },
    );
    setCookie(res, await sessions.start(user!._id), sessions.lifetimeSeconds);
    res.json({ accessToken: await tokens.sign(user!), user: publicUser(user!) });
  });

  api.post('/auth/refresh', async (req, res) => {
    const token = readCookie(req);
    const refreshed = token ? await sessions.refresh(token) : null;
    const user = refreshed ? await db.users.findOne({ _id: refreshed.userId }) : null;
    if (!refreshed || !user) {
      if (token) setCookie(res, '', 0);
      throw unauthorized();
    }
    if (refreshed.refreshToken) setCookie(res, refreshed.refreshToken, sessions.lifetimeSeconds);
    res.json({ accessToken: await tokens.sign(user), user: publicUser(user) });
  });

  api.post('/auth/logout', async (req, res) => {
    const token = readCookie(req);
    if (token) await sessions.end(token);
    setCookie(res, '', 0);
    res.status(204).end();
  });

  api.get('/me', async (req, res) => void res.json(publicUser(await currentUser(req))));

  api.patch('/me', async (req, res) => {
    const user = await currentUser(req);
    const body = profile.parse(req.body);
    await db.users.updateOne({ _id: user._id }, { $set: { name: body.name } });
    res.json(publicUser({ ...user, name: body.name }));
  });

  api.post('/me/addresses', async (req, res) => {
    const user = await currentUser(req);
    const created = { id: randomUUID(), ...address.parse(req.body) };
    // The index check inside the filter keeps the limit exact when requests race.
    const result = await db.users.updateOne(
      { _id: user._id, [`addresses.${MAX_ADDRESSES - 1}`]: { $exists: false } },
      { $push: { addresses: created } },
    );
    if (result.matchedCount === 0) {
      throw new ApiError(409, 'ADDRESS_LIMIT', `You can save up to ${MAX_ADDRESSES} addresses. Delete one first.`);
    }
    res.status(201).json(created);
  });

  api.put('/me/addresses/:id', async (req, res) => {
    const { userId } = await signedIn(req);
    const updated = { id: req.params.id, ...address.parse(req.body) };
    const result = await db.users.updateOne(
      { _id: new ObjectId(userId), 'addresses.id': req.params.id },
      { $set: { 'addresses.$': updated } },
    );
    if (result.matchedCount === 0) throw new ApiError(404, 'NOT_FOUND', 'Address not found.');
    res.json(updated);
  });

  api.delete('/me/addresses/:id', async (req, res) => {
    const { userId } = await signedIn(req);
    await db.users.updateOne({ _id: new ObjectId(userId) }, { $pull: { addresses: { id: req.params.id } } });
    res.status(204).end();
  });

  api.put('/admin/users/role', async (req, res) => {
    const admin = await currentUser(req);
    if (admin.role !== 'ADMIN') throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this.');
    const body = roleChange.parse(req.body);
    const user = await db.users.findOneAndUpdate(
      { phone: body.phone },
      { $set: { role: body.role } },
      { returnDocument: 'after' },
    );
    if (!user) throw new ApiError(404, 'NOT_FOUND', 'No user has signed in with that number yet.');
    // Existing access tokens still carry the old role until they expire; ending sessions caps that window.
    await sessions.endAll(user._id);
    res.json(publicUser(user));
  });

  app.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Not found.')));

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    let error: ApiError;
    if (err instanceof ApiError) error = err;
    else if (err instanceof z.ZodError) {
      error = new ApiError(400, 'VALIDATION_FAILED', err.issues[0]?.message ?? 'Invalid request.');
    } else if (typeof err === 'object' && err && 'status' in err && Number(err.status) >= 400 && Number(err.status) < 500) {
      error = new ApiError(Number(err.status), 'BAD_REQUEST', 'The request could not be read.');
    } else error = new ApiError(500, 'INTERNAL', 'Something went wrong. Please try again.');

    if (error.status >= 500) req.log.error({ err }, 'request failed');
    if (error.retryAfterSeconds) res.set('retry-after', String(error.retryAfterSeconds));
    res.status(error.status).json({ code: error.code, message: error.message });
  });

  return app;
}

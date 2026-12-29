import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Logger } from 'pino';
import { Counter, Gauge, Registry, collectDefaultMetrics } from 'prom-client';
import { Server, type DefaultEventsMap } from 'socket.io';
import { z } from 'zod';
import type { Config } from './config.js';
import { startConsumer } from './consumer.js';
import { createOrderStore, isWithRider, type Location } from './orders.js';

interface ServerEvents {
  'order:updated': (e: { orderId: string; status: string }) => void;
  'rider:location': (e: { orderId: string; location: Location }) => void;
}
interface ClientEvents {
  /** Replies false when the delivery is not known to be active yet, so that the rider tries again soon. */
  'rider:location': (payload: unknown, reply?: unknown) => void;
  'order:last-location': (orderId: unknown, reply: unknown) => void;
}
interface SocketData {
  userId: string;
  role: string;
  lastLocationAt: number;
}

const MIN_LOCATION_INTERVAL_MS = 400;
const locationInput = z.object({
  orderId: z.string().max(64),
  leg: z.enum(['PICKUP', 'DELIVERY']).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Degrees clockwise from north. */
  heading: z.number().min(0).max(360).optional(),
  /** Kilometres per hour. */
  speed: z.number().min(0).max(200).optional(),
  /** Metres along the route of this leg. */
  covered: z.number().min(0).optional(),
  /** Demo rides: seconds on the way in the scooter's own time, and how much faster than real time that runs. */
  elapsed: z.number().min(0).optional(),
  pace: z.number().min(1).max(100).optional(),
});

export async function createRealtime({ config, redis, log }: { config: Config; redis: Redis; log: Logger }) {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  const connections = new Gauge({ name: 'socket_connections', help: 'Open sockets', labelNames: ['role'], registers: [registry] });
  const events = new Counter({ name: 'order_events_total', help: 'Order events handled', labelNames: ['status'], registers: [registry] });

  const http = createServer(async (req, res) => {
    if (req.url === '/health/live') return void res.end('{"status":"UP"}');
    if (req.url === '/health/ready') {
      const up = await redis.ping().then(() => true, () => false);
      res.statusCode = up ? 200 : 503;
      return void res.end(JSON.stringify({ status: up ? 'UP' : 'DOWN' }));
    }
    if (req.url === '/metrics') {
      res.setHeader('content-type', registry.contentType);
      return void res.end(await registry.metrics());
    }
    res.statusCode = 404;
    res.end();
  });

  const pub = redis.duplicate();
  const sub = redis.duplicate();
  for (const connection of [pub, sub]) connection.on('error', (err) => log.error({ err }, 'redis adapter error'));

  const io = new Server<ClientEvents, ServerEvents, DefaultEventsMap, SocketData>(http, {
    // WebSocket only: long polling would need sticky sessions across replicas.
    transports: ['websocket'],
    maxHttpBufferSize: 10_000,
    adapter: createAdapter(pub, sub),
    serveClient: false,
  });

  const orders = createOrderStore(redis);
  const jwks = createRemoteJWKSet(new URL(config.JWKS_URL));

  io.use(async (socket, next) => {
    try {
      const { payload } = await jwtVerify(String(socket.handshake.auth['token'] ?? ''), jwks, {
        algorithms: ['RS256'],
        issuer: config.JWT_ISSUER,
        audience: config.JWT_AUDIENCE,
      });
      socket.data = { userId: payload.sub!, role: String(payload['role']), lastLocationAt: 0 };
      // Access tokens are short-lived. Drop the socket at expiry; the client reconnects with a fresh one.
      const expiry = setTimeout(() => socket.disconnect(true), payload.exp! * 1000 - Date.now());
      socket.on('disconnect', () => clearTimeout(expiry));
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const { userId, role } = socket.data;
    connections.inc({ role });
    socket.on('disconnect', () => connections.dec({ role }));

    void socket.join(`user:${userId}`);
    if (role === 'ADMIN') void socket.join('admins');
    if (role === 'RIDER') void socket.join('riders');

    socket.on('rider:location', async (payload, reply) => {
      const answer = (accepted: boolean) => typeof reply === 'function' && reply(accepted);
      try {
        const now = Date.now();
        if (role !== 'RIDER' || now - socket.data.lastLocationAt < MIN_LOCATION_INTERVAL_MS) return;
        const input = locationInput.safeParse(payload);
        if (!input.success) return;
        socket.data.lastLocationAt = now;

        const { orderId, ...position } = input.data;
        const order = await orders.find(orderId);
        if (order?.riderId !== userId || !isWithRider(order.status)) return void answer(false);
        const location = { ...position, at: now };
        await orders.saveLocation(orderId, location);
        io.to(`user:${order.customerId}`).emit('rider:location', { orderId, location });
        answer(true);
      } catch (err) {
        log.error({ err }, 'rider:location failed');
      }
    });

    socket.on('order:last-location', async (orderId, reply) => {
      if (typeof orderId !== 'string' || typeof reply !== 'function') return;
      try {
        const order = await orders.find(orderId);
        const allowed = order && (order.customerId === userId || order.riderId === userId || role === 'ADMIN');
        reply(allowed && isWithRider(order.status) ? await orders.lastLocation(orderId) : null);
      } catch (err) {
        log.error({ err }, 'order:last-location failed');
        reply(null);
      }
    });
  });

  const consumer = await startConsumer(
    redis,
    `${hostname()}-${process.pid}`,
    async (event) => {
      await orders.apply(event);
      const rooms = [`user:${event.customerId}`, 'admins'];
      if (event.riderId) rooms.push(`user:${event.riderId}`);
      // Every rider hears of a new order at once, and of each change that adds it to or takes it off their list.
      if (isWithRider(event.status) || event.status === 'CANCELLED') rooms.push('riders');
      io.to(rooms).emit('order:updated', { orderId: event.orderId, status: event.status });
      events.inc({ status: event.status });
    },
    log,
  );

  return {
    http,
    async close() {
      await consumer.stop();
      await io.close();
      pub.disconnect();
      sub.disconnect();
    },
  };
}

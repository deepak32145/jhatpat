import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Redis } from 'ioredis';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { pino } from 'pino';
import { io, type Socket } from 'socket.io-client';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRealtime } from '../src/app.js';
import { STREAM } from '../src/consumer.js';

let container: StartedTestContainer;
let redis: Redis;
let jwksServer: Server;
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let replicas: Awaited<ReturnType<typeof createRealtime>>[] = [];
let ports: number[] = [];
const sockets: Socket[] = [];

const port = (server: Server) => (server.address() as AddressInfo).port;

beforeAll(async () => {
  container = await new GenericContainer('redis:8-alpine').withExposedPorts(6379).start();
  redis = new Redis(container.getMappedPort(6379), container.getHost());
  keys = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test', alg: 'RS256' };
  jwksServer = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  }).listen(0);
  await once(jwksServer, 'listening');

  const config = {
    PORT: 0,
    LOG_LEVEL: 'silent',
    REDIS_URL: '',
    JWKS_URL: `http://127.0.0.1:${port(jwksServer)}/jwks`,
    JWT_ISSUER: 'jhatpat-identity',
    JWT_AUDIENCE: 'jhatpat',
  };
  // Two replicas, to prove that events cross between them.
  for (let i = 0; i < 2; i++) {
    const replica = await createRealtime({ config, redis, log: pino({ level: 'silent' }) });
    replica.http.listen(0);
    await once(replica.http, 'listening');
    replicas.push(replica);
  }
  ports = replicas.map((r) => port(r.http));
});

afterEach(() => sockets.splice(0).forEach((s) => s.disconnect()));

afterAll(async () => {
  await Promise.all(replicas.map((r) => r.close()));
  jwksServer?.close();
  redis?.disconnect();
  await container?.stop();
});

const token = (sub: string, role: string, expires = '5m') =>
  new SignJWT({ role })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setSubject(sub)
    .setIssuer('jhatpat-identity')
    .setAudience('jhatpat')
    .setExpirationTime(expires)
    .sign(keys.privateKey);

async function connect(sub: string, role: string, replica = 0, expires?: string) {
  const socket = io(`http://127.0.0.1:${ports[replica]}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    auth: { token: await token(sub, role, expires) },
  });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

const next = <T>(socket: Socket, event: string) => new Promise<T>((resolve) => socket.once(event, resolve));
const publish = (event: object) => redis.xadd(STREAM, '*', 'data', JSON.stringify(event));
const order = (orderId: string, over: object = {}) => ({
  orderId, customerId: 'cust', riderId: 'rider', status: 'OUT_FOR_DELIVERY', version: 5, ...over,
});

describe('realtime', () => {
  it('rejects a connection without a valid token', async () => {
    const socket = io(`http://127.0.0.1:${ports[0]}`, { transports: ['websocket'], forceNew: true, reconnection: false });
    sockets.push(socket);
    expect((await next<Error>(socket, 'connect_error')).message).toBe('UNAUTHORIZED');
  });

  it('closes the socket when its token expires', async () => {
    const socket = await connect('cust', 'CUSTOMER', 0, '2s');
    expect(await next(socket, 'disconnect')).toBe('io server disconnect');
  });

  it('delivers an update to its customer on any replica, and not to others', async () => {
    const [a, b, other] = await Promise.all([
      connect('cust', 'CUSTOMER', 0),
      connect('cust', 'CUSTOMER', 1),
      connect('someone-else', 'CUSTOMER', 1),
    ]);
    let leaked = false;
    other.on('order:updated', () => (leaked = true));
    const both = Promise.all([next(a, 'order:updated'), next(b, 'order:updated')]);
    await publish(order('o1', { status: 'PACKING', riderId: null }));
    expect(await both).toEqual(Array(2).fill({ orderId: 'o1', status: 'PACKING' }));
    expect(leaked).toBe(false);
  });

  it('survives malformed events', async () => {
    const socket = await connect('cust', 'CUSTOMER');
    const update = next(socket, 'order:updated');
    await redis.xadd(STREAM, '*', 'data', 'not json');
    await publish({ nonsense: true });
    await publish(order('o2'));
    expect(await update).toMatchObject({ orderId: 'o2' });
  });

  it('relays location only from the assigned rider', async () => {
    const customer = await connect('cust', 'CUSTOMER');
    const ready = next(customer, 'order:updated');
    await publish(order('o3'));
    await ready;

    const [rider, impostor] = await Promise.all([connect('rider', 'RIDER', 1), connect('impostor', 'RIDER', 1)]);
    const seen: { location: { lat: number } }[] = [];
    customer.on('rider:location', (e) => seen.push(e));
    const first = next(customer, 'rider:location');
    impostor.emit('rider:location', { orderId: 'o3', lat: 1, lng: 1 });
    await new Promise((r) => setTimeout(r, 200));
    rider.emit('rider:location', { orderId: 'o3', lat: 28.45, lng: 77.05, heading: 90, speed: 32, covered: 410, elapsed: 95.5, pace: 10 });
    await first;
    expect(seen.map((e) => e.location.lat)).toEqual([28.45]);

    expect(await customer.emitWithAck('order:last-location', 'o3')).toMatchObject({ lat: 28.45, heading: 90, speed: 32, covered: 410, elapsed: 95.5, pace: 10 });
    const stranger = await connect('stranger', 'CUSTOMER');
    expect(await stranger.emitWithAck('order:last-location', 'o3')).toBeNull();
  });

  it('announces a new order to every rider, but not to other customers', async () => {
    const [a, b, other] = await Promise.all([
      connect('rider-a', 'RIDER', 0),
      connect('rider-b', 'RIDER', 1),
      connect('someone-else', 'CUSTOMER', 1),
    ]);
    let leaked = false;
    other.on('order:updated', () => (leaked = true));
    const both = Promise.all([next(a, 'order:updated'), next(b, 'order:updated')]);
    await publish(order('o6', { status: 'PLACED', riderId: null, version: 1 }));
    expect(await both).toEqual(Array(2).fill({ orderId: 'o6', status: 'PLACED' }));
    expect(leaked).toBe(false);
  });

  it('follows the rider to the store, and forgets the position when the rider changes', async () => {
    const [customer, rider] = await Promise.all([connect('cust', 'CUSTOMER'), connect('rider', 'RIDER')]);
    const publishAndWait = async (over: object) => {
      const heard = next(customer, 'order:updated');
      await publish(order('o7', over));
      await heard;
    };
    await publishAndWait({ status: 'PACKING', version: 3 });
    const position = { orderId: 'o7', leg: 'PICKUP', lat: 28.45, lng: 77.05, covered: 120 };
    expect(await rider.emitWithAck('rider:location', position)).toBe(true);
    expect(await customer.emitWithAck('order:last-location', 'o7')).toMatchObject({ leg: 'PICKUP', covered: 120 });
    await publishAndWait({ status: 'READY', version: 4 });
    expect(await customer.emitWithAck('order:last-location', 'o7')).toMatchObject({ covered: 120 });
    await publishAndWait({ status: 'READY', version: 5, riderId: null });
    expect(await customer.emitWithAck('order:last-location', 'o7')).toBeNull();
  });

  it('tells a rider who is ahead of the claim event to try again', async () => {
    const [customer, rider] = await Promise.all([connect('cust', 'CUSTOMER'), connect('rider', 'RIDER')]);
    const position = { orderId: 'o5', lat: 28.45, lng: 77.05 };
    expect(await rider.emitWithAck('rider:location', position)).toBe(false);
    const claimed = next(customer, 'order:updated');
    await publish(order('o5'));
    await claimed;
    await new Promise((r) => setTimeout(r, 1100));
    expect(await rider.emitWithAck('rider:location', position)).toBe(true);
  });

  it('ignores an event that is older than the known state', async () => {
    const customer = await connect('cust', 'CUSTOMER');
    let count = 0;
    const both = new Promise<void>((resolve) => customer.on('order:updated', () => ++count === 2 && resolve()));
    await publish(order('o4', { version: 6, status: 'DELIVERED' }));
    await publish(order('o4', { version: 5 }));
    await both;
    expect(await redis.hget('rt:order:o4', 'status')).toBe('DELIVERED');
  });
});

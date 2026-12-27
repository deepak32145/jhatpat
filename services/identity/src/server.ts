import { Redis } from 'ioredis';
import { pino } from 'pino';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { connectDb } from './db.js';
import { createSms } from './sms.js';

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL, base: { service: 'identity' } });

const db = await connectDb(config.IDENTITY_MONGO_URI);
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 3 });
redis.on('error', (err) => log.error({ err }, 'redis error'));

const app = await createApp({ config, db, redis, sendSms: createSms(config, log), log });
const server = app.listen(config.PORT, () => log.info({ port: config.PORT }, 'identity listening'));
// Longer than the gateway's keep-alive, so it never reuses a socket that is closing here.
server.keepAliveTimeout = 75_000;

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, 'shutting down');
  setTimeout(() => process.exit(1), 15_000).unref();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeIdleConnections();
  });
  await Promise.allSettled([db.client.close(), redis.quit()]);
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

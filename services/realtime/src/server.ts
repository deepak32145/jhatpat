import { Redis } from 'ioredis';
import { pino } from 'pino';
import { createRealtime } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL, base: { service: 'realtime' } });
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 3 });
redis.on('error', (err) => log.error({ err }, 'redis error'));

const realtime = await createRealtime({ config, redis, log });
realtime.http.listen(config.PORT, () => log.info({ port: config.PORT }, 'realtime listening'));

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, 'shutting down');
  setTimeout(() => process.exit(1), 15_000).unref();
  await realtime.close();
  redis.disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { orderEvent, type OrderEvent } from './orders.js';

export const STREAM = 'order-events';
const GROUP = 'realtime';
const STALE_MS = 30_000;

type Entry = [id: string, fields: string[] | null];

/**
 * Reads order events through a consumer group: each event is handled by one replica, and is retried by
 * another if that replica dies before acknowledging it.
 */
export async function startConsumer(
  redis: Redis,
  consumer: string,
  handle: (event: OrderEvent) => Promise<void>,
  log: Logger,
) {
  // XREADGROUP blocks its connection, so it needs one of its own.
  const blocking = redis.duplicate({ maxRetriesPerRequest: null });
  blocking.on('error', (err) => log.error({ err }, 'redis consumer error'));
  let running = true;

  const ensureGroup = () =>
    redis.xgroup('CREATE', STREAM, GROUP, '$', 'MKSTREAM').catch((err: Error) => {
      if (!err.message.includes('BUSYGROUP')) throw err;
    });

  async function process(entries: Entry[]) {
    for (const [id, fields] of entries) {
      const data = fields?.[fields.indexOf('data') + 1];
      try {
        const parsed = orderEvent.safeParse(data ? JSON.parse(data) : null);
        // A malformed event will never succeed; acknowledge it rather than retry forever.
        if (parsed.success) await handle(parsed.data);
        else log.error({ id, error: parsed.error.message }, 'dropping malformed event');
      } catch (err) {
        if (!(err instanceof SyntaxError)) {
          log.error({ err, id }, 'event failed, will be retried');
          continue;
        }
        log.error({ id }, 'dropping event that is not JSON');
      }
      await redis.xack(STREAM, GROUP, id);
    }
  }

  await ensureGroup();
  const loop = (async () => {
    let lastClaim = 0;
    while (running) {
      try {
        if (Date.now() - lastClaim > STALE_MS) {
          const claimed = (await redis.xautoclaim(STREAM, GROUP, consumer, STALE_MS, '0', 'COUNT', 50)) as [string, Entry[]];
          await process(claimed[1]);
          lastClaim = Date.now();
        }
        const batch = (await blocking.xreadgroup(
          'GROUP', GROUP, consumer, 'COUNT', 50, 'BLOCK', 5000, 'STREAMS', STREAM, '>',
        )) as [string, Entry[]][] | null;
        if (batch?.[0]) await process(batch[0][1]);
      } catch (err) {
        if (!running) break;
        log.error({ err }, 'consumer loop error');
        if (err instanceof Error && err.message.includes('NOGROUP')) await ensureGroup().catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  })();

  return {
    async stop() {
      running = false;
      blocking.disconnect();
      await loop;
    },
  };
}

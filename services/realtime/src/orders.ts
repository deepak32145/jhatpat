import type { Redis } from 'ioredis';
import { z } from 'zod';

/** Published by the commerce service (see OutboxPublisher.java). Keep the two in step. */
export const orderEvent = z.object({
  orderId: z.string(),
  customerId: z.string(),
  riderId: z.string().nullish(),
  status: z.string(),
  version: z.number(),
});
export type OrderEvent = z.infer<typeof orderEvent>;

export interface Location {
  lat: number;
  lng: number;
  heading?: number | undefined;
  speed?: number | undefined;
  covered?: number | undefined;
  at: number;
}

const DAY = 86_400;
const orderKey = (id: string) => `rt:order:${id}`;
const locationKey = (id: string) => `rt:location:${id}`;

/** Ignores events older than what is stored, so late or repeated deliveries do no harm. */
const APPLY = `
local current = tonumber(redis.call('HGET', KEYS[1], 'version') or '-1')
if tonumber(ARGV[1]) <= current then return 0 end
redis.call('HSET', KEYS[1], 'version', ARGV[1], 'customerId', ARGV[2], 'riderId', ARGV[3], 'status', ARGV[4])
redis.call('EXPIRE', KEYS[1], ARGV[5])
return 1`;

export function createOrderStore(redis: Redis) {
  return {
    async apply(e: OrderEvent): Promise<void> {
      await redis.eval(APPLY, 1, orderKey(e.orderId), e.version, e.customerId, e.riderId ?? '', e.status, DAY);
    },
    async find(orderId: string) {
      const order = await redis.hgetall(orderKey(orderId));
      return order['customerId']
        ? { customerId: order['customerId'], riderId: order['riderId'] ?? '', status: order['status'] ?? '' }
        : null;
    },
    async saveLocation(orderId: string, location: Location): Promise<void> {
      await redis.set(locationKey(orderId), JSON.stringify(location), 'EX', 3600);
    },
    async lastLocation(orderId: string): Promise<Location | null> {
      const raw = await redis.get(locationKey(orderId));
      return raw ? (JSON.parse(raw) as Location) : null;
    },
  };
}

export type OrderStore = ReturnType<typeof createOrderStore>;

import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Config } from './config.js';
import { ApiError } from './errors.js';
import type { SendSms } from './sms.js';

const RESEND_SECONDS = 30;
const MAX_ATTEMPTS = 5;
const HOUR = 3600;
const SENDS_PER_PHONE_PER_HOUR = 6;

/** Atomic counter with a fixed window, so a crash can never leave a key without an expiry. */
const INCR_WINDOW = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n`;

/** Counts the attempt and returns the stored hash in one step, so parallel guesses cannot exceed the limit. */
const TAKE_ATTEMPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then return false end
if redis.call('HINCRBY', KEYS[1], 'attempts', 1) > tonumber(ARGV[1]) then
  redis.call('DEL', KEYS[1])
  return false
end
return redis.call('HGET', KEYS[1], 'hash')`;

export function createOtp(redis: Redis, config: Config, sendSms: SendSms) {
  const hash = (phone: string, code: string) =>
    createHmac('sha256', config.OTP_PEPPER).update(`${phone}:${code}`).digest('hex');

  async function limit(key: string, max: number): Promise<void> {
    const count = Number(await redis.eval(INCR_WINDOW, 1, key, HOUR));
    if (count > max) {
      const ttl = Math.max(await redis.ttl(key), 1);
      throw new ApiError(429, 'TOO_MANY_REQUESTS', 'Too many attempts. Please try again later.', ttl);
    }
  }

  return {
    async request(phone: string, ip: string) {
      const cooldownKey = `otp:cooldown:${phone}`;
      if (!(await redis.set(cooldownKey, '1', 'EX', RESEND_SECONDS, 'NX'))) {
        const ttl = Math.max(await redis.ttl(cooldownKey), 1);
        throw new ApiError(429, 'OTP_COOLDOWN', `Please wait ${ttl} seconds before asking for a new code.`, ttl);
      }
      await limit(`otp:phone:${phone}`, SENDS_PER_PHONE_PER_HOUR);
      await limit(`otp:ip:${ip}`, config.OTP_SENDS_PER_IP_PER_HOUR);

      const code = config.DEV_FIXED_OTP ?? String(randomInt(0, 1_000_000)).padStart(6, '0');
      const key = `otp:code:${phone}`;
      await redis
        .multi()
        .del(key)
        .hset(key, { hash: hash(phone, code), attempts: 0 })
        .expire(key, config.OTP_TTL_SECONDS)
        .exec();
      try {
        await sendSms(phone, `${code} is your Jhatpat login code. It expires in ${config.OTP_TTL_SECONDS / 60} minutes.`);
      } catch (cause) {
        await redis.del(key, cooldownKey);
        throw Object.assign(new ApiError(502, 'SMS_FAILED', 'We could not send the code. Please try again.'), { cause });
      }
      return { expiresInSeconds: config.OTP_TTL_SECONDS, resendInSeconds: RESEND_SECONDS };
    },

    async verify(phone: string, code: string, ip: string): Promise<void> {
      await limit(`otp:check:${ip}`, config.OTP_SENDS_PER_IP_PER_HOUR * 3);
      const key = `otp:code:${phone}`;
      const stored = (await redis.eval(TAKE_ATTEMPT, 1, key, MAX_ATTEMPTS)) as string | null;
      const ok = stored !== null && timingSafeEqual(Buffer.from(stored), Buffer.from(hash(phone, code)));
      // DEL returns 1 for exactly one caller, which makes the code single-use under concurrency.
      if (!ok || (await redis.del(key)) !== 1) {
        throw new ApiError(400, 'INVALID_OTP', 'That code is wrong or has expired.');
      }
    },
  };
}

export type Otp = ReturnType<typeof createOtp>;

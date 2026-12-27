import { z } from 'zod';

const flag = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');

const schema = z
  .object({
    APP_ENV: z.enum(['development', 'staging', 'production']),
    PORT: z.coerce.number().default(4000),
    LOG_LEVEL: z.string().default('info'),
    IDENTITY_MONGO_URI: z.string().min(1),
    REDIS_URL: z.string().min(1),
    /** Base64 of a PKCS#8 RSA private key in PEM form. Shared by all replicas. */
    JWT_PRIVATE_KEY_B64: z.string().min(1),
    JWT_ISSUER: z.string().default('jhatpat-identity'),
    JWT_AUDIENCE: z.string().default('jhatpat'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().default(900),
    SESSION_TTL_DAYS: z.coerce.number().default(30),
    OTP_PEPPER: z.string().min(32),
    OTP_TTL_SECONDS: z.coerce.number().default(300),
    /** Generous, because mobile networks put very many customers behind one address. Lower it if SMS is abused. */
    OTP_SENDS_PER_IP_PER_HOUR: z.coerce.number().default(300),
    /** Fixed code for local work. Refused when APP_ENV=production. */
    DEV_FIXED_OTP: z.string().regex(/^\d{6}$/).optional().or(z.literal('').transform(() => undefined)),
    COOKIE_SECURE: flag,
    /** Comma-separated E.164 numbers that become ADMIN when they sign in. */
    ADMIN_PHONES: z.string().default('').transform((v) => v.split(',').map((p) => p.trim()).filter(Boolean)),
    /** Same idea for riders; handy for local work. */
    RIDER_PHONES: z.string().default('').transform((v) => v.split(',').map((p) => p.trim()).filter(Boolean)),
    SMS_PROVIDER: z.enum(['console', 'twilio']).default('console'),
    TWILIO_ACCOUNT_SID: z.string().default(''),
    TWILIO_AUTH_TOKEN: z.string().default(''),
    TWILIO_FROM: z.string().default(''),
  })
  .superRefine((c, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (c.SMS_PROVIDER === 'twilio' && !(c.TWILIO_ACCOUNT_SID && c.TWILIO_AUTH_TOKEN && c.TWILIO_FROM)) {
      fail('SMS_PROVIDER=twilio needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM');
    }
    if (c.APP_ENV === 'production') {
      if (c.DEV_FIXED_OTP) fail('DEV_FIXED_OTP must not be set in production');
      if (c.SMS_PROVIDER === 'console') fail('SMS_PROVIDER=console must not be used in production');
      if (!c.COOKIE_SECURE) fail('COOKIE_SECURE must be true in production');
    }
  });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

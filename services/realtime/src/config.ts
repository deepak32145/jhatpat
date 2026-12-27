import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().default(4000),
  LOG_LEVEL: z.string().default('info'),
  REDIS_URL: z.string().min(1),
  JWKS_URL: z.url(),
  JWT_ISSUER: z.string().default('jhatpat-identity'),
  JWT_AUDIENCE: z.string().default('jhatpat'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

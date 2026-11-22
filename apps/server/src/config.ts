/** Environment configuration, validated at startup. */
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(2567),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  /** Comma-separated list of allowed browser origins. */
  CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  /** Number of reverse-proxy hops to trust for client IPs (Fly.io / Railway: 1). */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  /** Set to "true" to run without bots (deterministic automated tests). */
  DISABLE_BOTS: z
    .enum(['true', 'false', '1', '0'])
    .default('false')
    .transform((v) => v === 'true' || v === '1'),
});

export type Config = z.infer<typeof EnvSchema> & { allowedOrigins: string[] };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const allowedOrigins = parsed.data.CLIENT_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
  return { ...parsed.data, allowedOrigins };
}

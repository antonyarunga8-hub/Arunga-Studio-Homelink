import { z } from 'zod';

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    MONGODB_URI: z.string().min(1),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
    AUTH_PROVIDER: z.enum(['local', 'firebase']).default('local'),
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    FIREBASE_PROJECT_ID: z.string().optional(),
    DEVICE_ID_PEPPER: z.string().min(16, 'DEVICE_ID_PEPPER must be at least 16 characters'),
    ALLOW_DEV_GATEWAYS: bool,
    ENABLE_GENERAL_PAYMENTS: bool,
    TELEMETRY_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    RATE_LIMIT_DISABLED: bool,
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.ALLOW_DEV_GATEWAYS) {
        ctx.addIssue({ code: 'custom', path: ['ALLOW_DEV_GATEWAYS'], message: 'Development gateways must be disabled in production' });
      }
      if (env.RATE_LIMIT_DISABLED) {
        ctx.addIssue({ code: 'custom', path: ['RATE_LIMIT_DISABLED'], message: 'Rate limiting cannot be disabled in production' });
      }
      if (env.JWT_ACCESS_SECRET.startsWith('replace-with')) {
        ctx.addIssue({ code: 'custom', path: ['JWT_ACCESS_SECRET'], message: 'Placeholder secret used in production' });
      }
      if (env.DEVICE_ID_PEPPER.startsWith('replace-with')) {
        ctx.addIssue({ code: 'custom', path: ['DEVICE_ID_PEPPER'], message: 'Placeholder pepper used in production' });
      }
    }
    if (env.ENABLE_GENERAL_PAYMENTS) {
      ctx.addIssue({ code: 'custom', path: ['ENABLE_GENERAL_PAYMENTS'], message: 'Payments are not approved for Home Link' });
    }
    if (env.AUTH_PROVIDER === 'firebase' && !env.FIREBASE_PROJECT_ID) {
      ctx.addIssue({ code: 'custom', path: ['FIREBASE_PROJECT_ID'], message: 'Required when AUTH_PROVIDER=firebase' });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

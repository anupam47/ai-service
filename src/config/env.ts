import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5001),
  SERVICE_NAME: z.string().trim().min(1).default('ai-service'),
  CLIENT_ORIGIN: z.url(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  APP_COMMIT_SHA: z.string().trim().min(7).optional(),
  RENDER_GIT_COMMIT: z.string().trim().min(7).optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));

  throw new Error(`Invalid environment configuration: ${JSON.stringify(issues)}`);
}

export const env = parsed.data;
export const deploymentCommitSha =
  parsed.data.APP_COMMIT_SHA ?? parsed.data.RENDER_GIT_COMMIT ?? null;
export type Environment = typeof env;

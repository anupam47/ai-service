import 'dotenv/config';
import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

    PORT: z.coerce.number().int().min(1).max(65535).default(5001),

    SERVICE_NAME: z.string().trim().min(1).default('ai-service'),

    CLIENT_ORIGIN: z.url(),

    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),

    // Centralized Authentication Service

    AUTH_SERVICE_BASE_URL: z
      .url()
      .default('https://taans.onrender.com/api/v1')
      .refine((value) => {
        try {
          const url = new URL(value);

          return (
            (url.protocol === 'https:' ||
              (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) &&
            !url.username &&
            !url.password &&
            !url.search &&
            !url.hash
          );
        } catch {
          return false;
        }
      }, 'Invalid authentication service URL'),

    AUTH_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(10000),

    // API Rate Limiting

    API_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(86400000).default(60000),

    API_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(100),

    AI_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(86400000).default(60000),

    AI_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(10),

    // Google Gemini Configuration
    LLM_PROVIDER: z.enum(['gemini']).default('gemini'),
    GEMINI_API_KEY: z
      .string()
      .trim()
      .optional()
      .transform((value) => (value === '' ? undefined : value)),

    GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),

    GEMINI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),

    GEMINI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(128).max(65536).default(2048),

    // Gemini Provider Quota

    GEMINI_RPM_LIMIT: z.coerce.number().int().positive().default(12),

    GEMINI_TPM_LIMIT: z.coerce.number().int().positive().default(200000),

    GEMINI_RPD_LIMIT: z.coerce.number().int().positive().default(450),

    // Deployment Metadata

    APP_COMMIT_SHA: z.string().trim().min(7).optional(),

    RENDER_GIT_COMMIT: z.string().trim().min(7).optional(),

    // MongoDB Configuration

    MONGODB_URI: z
      .string()
      .trim()
      .optional()
      .refine(
        (value) => value === undefined || /^mongodb(?:\+srv)?:\/\/[^\s]+$/u.test(value),
        'MONGODB_URI must be a mongodb:// or mongodb+srv:// connection string',
      ),

    MONGODB_DB_NAME: z.string().trim().min(1).default('ai_service_db'),

    MONGODB_MAX_POOL_SIZE: z.coerce.number().int().min(1).max(1000).default(10),

    MONGODB_MIN_POOL_SIZE: z.coerce.number().int().min(0).max(1000).default(0),

    MONGODB_SERVER_SELECTION_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(100)
      .max(120000)
      .default(10000),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV === 'production' && value.MONGODB_URI === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'MONGODB_URI is required in production',
      });
    }

    if (value.MONGODB_MIN_POOL_SIZE > value.MONGODB_MAX_POOL_SIZE) {
      context.addIssue({
        code: 'custom',
        path: ['MONGODB_MIN_POOL_SIZE'],
        message: 'MONGODB_MIN_POOL_SIZE cannot exceed MONGODB_MAX_POOL_SIZE',
      });
    }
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

import { describe, expect, it } from 'vitest';
import { envSchema } from '../../src/config/env.js';

const baseEnvironment = {
  NODE_ENV: 'test',
  PORT: '5001',
  SERVICE_NAME: 'ai-service',
  CLIENT_ORIGIN: 'http://localhost:8379',
  LOG_LEVEL: 'info',
  MONGODB_URI: 'mongodb://127.0.0.1:27017',
  MONGODB_DB_NAME: 'ai_service_db',
  MONGODB_MAX_POOL_SIZE: '10',
  MONGODB_MIN_POOL_SIZE: '0',
  MONGODB_SERVER_SELECTION_TIMEOUT_MS: '10000',
};

describe('database environment validation', () => {
  it('accepts supported MongoDB connection strings', () => {
    expect(envSchema.safeParse(baseEnvironment).success).toBe(true);
    expect(
      envSchema.safeParse({
        ...baseEnvironment,
        MONGODB_URI: 'mongodb+srv://example.mongodb.net/ai',
      }).success,
    ).toBe(true);
  });

  it('requires MongoDB URI in production', () => {
    const result = envSchema.safeParse({
      ...baseEnvironment,
      NODE_ENV: 'production',
      MONGODB_URI: undefined,
    });

    expect(result.success).toBe(false);
  });

  it('rejects an invalid pool configuration', () => {
    const result = envSchema.safeParse({
      ...baseEnvironment,
      MONGODB_MIN_POOL_SIZE: '11',
      MONGODB_MAX_POOL_SIZE: '10',
    });

    expect(result.success).toBe(false);
  });

  it('rejects unsupported connection formats', () => {
    const result = envSchema.safeParse({
      ...baseEnvironment,
      MONGODB_URI: 'postgres://localhost/database',
    });

    expect(result.success).toBe(false);
  });
});

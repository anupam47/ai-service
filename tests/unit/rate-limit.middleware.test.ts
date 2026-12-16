import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createUserRateLimiter } from '../../src/shared/middlewares/rate-limit.middleware.js';
import { errorHandler } from '../../src/shared/middlewares/error-handler.middleware.js';
import type { AuthContext } from '../../src/integrations/auth/auth.types.js';

const firstUserId = '507f1f77bcf86cd799439011';
const secondUserId = '507f1f77bcf86cd799439012';

function createAuthContext(userId: string): AuthContext {
  return {
    userId,
    sessionId: '550e8400-e29b-41d4-a716-446655440000',
    role: 'user',
    permissions: [],
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
}

function createTestApp() {
  const app = express();

  const generalLimiter = createUserRateLimiter({
    windowMs: 60000,
    limit: 3,
    message: 'General API rate limit exceeded',
  });

  const aiLimiter = createUserRateLimiter({
    windowMs: 60000,
    limit: 2,
    message: 'AI generation rate limit exceeded',
  });

  app.use((req, _res, next) => {
    const userId = req.get('x-test-user-id');

    if (userId) {
      req.auth = createAuthContext(userId);
    }

    next();
  });

  app.get('/general', generalLimiter, (_req, res) => {
    res.status(200).json({ success: true });
  });

  app.post('/generate', generalLimiter, aiLimiter, (_req, res) => {
    res.status(200).json({ success: true });
  });

  app.get('/health', (_req, res) => {
    res.status(200).json({ success: true });
  });

  app.use(errorHandler);

  return app;
}

describe('User rate limiting middleware', () => {
  it('allows requests within the configured limit', async () => {
    const app = createTestApp();

    for (let index = 0; index < 3; index += 1) {
      const response = await request(app).get('/general').set('x-test-user-id', firstUserId);

      expect(response.status).toBe(200);
    }
  });

  it('rejects requests exceeding the configured limit', async () => {
    const app = createTestApp();

    for (let index = 0; index < 3; index += 1) {
      await request(app).get('/general').set('x-test-user-id', firstUserId);
    }

    const response = await request(app).get('/general').set('x-test-user-id', firstUserId);

    expect(response.status).toBe(429);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'General API rate limit exceeded',
      },
    });
  });

  it('maintains independent counters for different users', async () => {
    const app = createTestApp();

    for (let index = 0; index < 3; index += 1) {
      await request(app).get('/general').set('x-test-user-id', firstUserId);
    }

    const blockedResponse = await request(app).get('/general').set('x-test-user-id', firstUserId);

    const allowedResponse = await request(app).get('/general').set('x-test-user-id', secondUserId);

    expect(blockedResponse.status).toBe(429);
    expect(allowedResponse.status).toBe(200);
  });

  it('rejects requests without authenticated user context', async () => {
    const app = createTestApp();

    const response = await request(app).get('/general');

    expect(response.status).toBe(401);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'AUTH_REQUIRED',
        message: 'Authentication is required',
      },
    });
  });

  it('includes standard rate limit headers', async () => {
    const app = createTestApp();

    const response = await request(app).get('/general').set('x-test-user-id', firstUserId);

    expect(response.status).toBe(200);
    expect(response.headers.ratelimit).toBeDefined();
    expect(response.headers['ratelimit-policy']).toBeDefined();
    expect(response.headers['x-ratelimit-limit']).toBeUndefined();
  });

  it('includes Retry-After when the limit is exceeded', async () => {
    const app = createTestApp();

    for (let index = 0; index < 3; index += 1) {
      await request(app).get('/general').set('x-test-user-id', firstUserId);
    }

    const response = await request(app).get('/general').set('x-test-user-id', firstUserId);

    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBeDefined();
  });

  it('enforces the stricter AI generation limit', async () => {
    const app = createTestApp();

    for (let index = 0; index < 2; index += 1) {
      const response = await request(app).post('/generate').set('x-test-user-id', firstUserId);

      expect(response.status).toBe(200);
    }

    const response = await request(app).post('/generate').set('x-test-user-id', firstUserId);

    expect(response.status).toBe(429);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'AI generation rate limit exceeded',
      },
    });
  });

  it('does not restrict public health endpoints', async () => {
    const app = createTestApp();

    for (let index = 0; index < 4; index += 1) {
      await request(app).get('/general').set('x-test-user-id', firstUserId);
    }

    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
  });
});

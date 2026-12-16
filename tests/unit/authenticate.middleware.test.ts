import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { authenticate } from '../../src/shared/middlewares/authenticate.middleware.js';
import { validateAccessToken } from '../../src/integrations/auth/auth.client.js';
import { AuthClientError } from '../../src/integrations/auth/auth.types.js';
import { errorHandler } from '../../src/shared/middlewares/error-handler.middleware.js';

vi.mock('../../src/integrations/auth/auth.client.js', () => ({
  validateAccessToken: vi.fn(),
}));

const validateAccessTokenMock = vi.mocked(validateAccessToken);

const validContext = {
  userId: '507f1f77bcf86cd799439011',
  sessionId: '550e8400-e29b-41d4-a716-446655440000',
  role: 'user',
  permissions: ['interview:create'],
  expiresAt: new Date(Date.now() + 600000).toISOString(),
};

const app = express();

app.get('/protected', authenticate, (req, res) => {
  res.status(200).json({
    success: true,
    data: req.auth,
  });
});

app.get('/public', (_req, res) => {
  res.status(200).json({
    success: true,
  });
});

app.use(errorHandler);

beforeEach(() => {
  vi.resetAllMocks();
});

describe('Authentication middleware', () => {
  it('allows authenticated requests', async () => {
    validateAccessTokenMock.mockResolvedValue(validContext);

    const response = await request(app).get('/protected').set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: validContext,
    });

    expect(response.headers['cache-control']).toBe('no-store');

    expect(validateAccessTokenMock).toHaveBeenCalledExactlyOnceWith('test-token');
  });

  it('rejects requests without authorization header', async () => {
    const response = await request(app).get('/protected');

    expect(response.status).toBe(401);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'AUTH_TOKEN_MISSING',
        message: 'Authorization credentials are required',
      },
    });

    expect(validateAccessTokenMock).not.toHaveBeenCalled();
  });

  it.each(['Basic test-token', 'Bearer', 'Bearer token extra', 'Bearer token,another-token'])(
    'rejects malformed authorization header: %s',
    async (header) => {
      const response = await request(app).get('/protected').set('Authorization', header);

      expect(response.status).toBe(401);

      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'AUTH_HEADER_INVALID',
          message: 'Invalid authorization header',
        },
      });

      expect(validateAccessTokenMock).not.toHaveBeenCalled();
    },
  );

  it('accepts case-insensitive Bearer scheme', async () => {
    validateAccessTokenMock.mockResolvedValue(validContext);

    const response = await request(app).get('/protected').set('Authorization', 'bearer test-token');

    expect(response.status).toBe(200);
  });

  it.each([
    new AuthClientError('AUTH_TOKEN_INVALID', 401, 'Invalid access token'),
    new AuthClientError('AUTH_RATE_LIMITED', 429, 'Authentication rate limit exceeded'),
    new AuthClientError('AUTH_SERVICE_UNAVAILABLE', 503, 'Authentication service unavailable'),
    new AuthClientError('AUTH_SERVICE_TIMEOUT', 503, 'Authentication service timed out'),
    new AuthClientError('AUTH_INVALID_RESPONSE', 502, 'Invalid authentication service response'),
  ])('handles authentication error $code', async (error) => {
    validateAccessTokenMock.mockRejectedValue(error);

    const response = await request(app).get('/protected').set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(error.statusCode);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('allows public routes without authentication', async () => {
    const response = await request(app).get('/public');

    expect(response.status).toBe(200);
    expect(validateAccessTokenMock).not.toHaveBeenCalled();
  });
});

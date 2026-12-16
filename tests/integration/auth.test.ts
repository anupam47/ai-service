import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';

const endpoint = '/api/v1/auth/me';

const validContext = {
  userId: '507f1f77bcf86cd799439011',
  sessionId: '550e8400-e29b-41d4-a716-446655440000',
  role: 'user',
  permissions: ['interview:create', 'interview:read'],
  expiresAt: new Date(Date.now() + 600000).toISOString(),
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Protected authentication API', () => {
  it('rejects requests without an access token', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    const response = await request(app).get(endpoint);

    expect(response.status).toBe(401);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_TOKEN_MISSING',
      },
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed authorization headers', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    const response = await request(app).get(endpoint).set('Authorization', 'Basic invalid-token');

    expect(response.status).toBe(401);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_HEADER_INVALID',
      },
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['user', 'admin', 'superadmin', 'owner'])(
    'allows authenticated role: %s',
    async (role) => {
      const context = {
        ...validContext,
        role,
      };

      const fetchMock = vi.fn().mockResolvedValue(
        Response.json({
          success: true,
          data: context,
        }),
      );

      vi.stubGlobal('fetch', fetchMock);

      const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

      expect(response.status).toBe(200);

      expect(response.body).toEqual({
        success: true,
        data: context,
      });

      expect(response.headers['cache-control']).toBe('no-store');

      const baseUrl = env.AUTH_SERVICE_BASE_URL.replace(/\/+$/u, '');

      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
        `${baseUrl}/auth/validate`,
        expect.objectContaining({
          method: 'POST',
          headers: {
            Authorization: 'Bearer test-token',
            Accept: 'application/json',
          },
        }),
      );
    },
  );

  it('rejects authenticated users with unauthorized roles', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          success: true,
          data: {
            ...validContext,
            role: 'unknown',
          },
        }),
      ),
    );

    const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(403);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_ROLE_FORBIDDEN',
      },
    });
  });

  it.each([
    [401, 401, 'AUTH_TOKEN_INVALID'],
    [429, 429, 'AUTH_RATE_LIMITED'],
    [500, 503, 'AUTH_SERVICE_UNAVAILABLE'],
    [503, 503, 'AUTH_SERVICE_UNAVAILABLE'],
  ])('handles Taans status %s correctly', async (upstreamStatus, expectedStatus, code) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(null, {
          status: upstreamStatus,
        }),
      ),
    );

    const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(expectedStatus);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code,
      },
    });
  });

  it('rejects malformed Taans responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          success: true,
          data: {},
        }),
      ),
    );

    const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(502);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_INVALID_RESPONSE',
      },
    });
  });

  it('keeps health and version endpoints public', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    const healthResponse = await request(app).get('/health');
    const versionResponse = await request(app).get('/version');

    expect(healthResponse.status).toBe(200);
    expect(versionResponse.status).toBe(200);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

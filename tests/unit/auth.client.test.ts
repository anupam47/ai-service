import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/config/env.js', () => ({
  env: {
    AUTH_SERVICE_BASE_URL: 'https://taans.onrender.com/api/v1',
    AUTH_SERVICE_TIMEOUT_MS: 1000,
  },
}));

import { validateAccessToken } from '../../src/integrations/auth/auth.client.js';

const validContext = {
  userId: '507f1f77bcf86cd799439011',
  sessionId: '550e8400-e29b-41d4-a716-446655440000',
  role: 'user',
  permissions: [],
  expiresAt: new Date(Date.now() + 600000).toISOString(),
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Authentication client', () => {
  it('returns the authenticated user context', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        success: true,
        data: validContext,
      }),
    );

    vi.stubGlobal('fetch', fetchMock);

    const result = await validateAccessToken('test-token');

    expect(result).toEqual(validContext);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://taans.onrender.com/api/v1/auth/validate',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-token',
          Accept: 'application/json',
        },
        redirect: 'error',
        cache: 'no-store',
      }),
    );
  });

  it.each(['', 'invalid token', ' token'])(
    'rejects malformed token without calling Taans',
    async (token) => {
      const fetchMock = vi.fn();

      vi.stubGlobal('fetch', fetchMock);

      await expect(validateAccessToken(token)).rejects.toMatchObject({
        code: 'AUTH_TOKEN_INVALID',
        statusCode: 401,
      });

      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    [401, 'AUTH_TOKEN_INVALID', 401],
    [429, 'AUTH_RATE_LIMITED', 429],
    [500, 'AUTH_SERVICE_UNAVAILABLE', 503],
    [503, 'AUTH_SERVICE_UNAVAILABLE', 503],
  ])('handles upstream status %s', async (status, code, statusCode) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })));

    await expect(validateAccessToken('test-token')).rejects.toMatchObject({
      code,
      statusCode,
    });
  });

  it('rejects malformed authentication responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          success: true,
          data: {},
        }),
      ),
    );

    await expect(validateAccessToken('test-token')).rejects.toMatchObject({
      code: 'AUTH_INVALID_RESPONSE',
      statusCode: 502,
    });
  });

  it('rejects invalid JSON responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('invalid-json')));

    await expect(validateAccessToken('test-token')).rejects.toMatchObject({
      code: 'AUTH_INVALID_RESPONSE',
      statusCode: 502,
    });
  });

  it('rejects expired authentication context', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          success: true,
          data: {
            ...validContext,
            expiresAt: new Date(Date.now() - 60000).toISOString(),
          },
        }),
      ),
    );

    await expect(validateAccessToken('test-token')).rejects.toMatchObject({
      code: 'AUTH_TOKEN_INVALID',
      statusCode: 401,
    });
  });

  it('handles network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Network error')));

    await expect(validateAccessToken('test-token')).rejects.toMatchObject({
      code: 'AUTH_SERVICE_UNAVAILABLE',
      statusCode: 503,
    });
  });

  it('handles authentication request timeouts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, options: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            const signal = options.signal;

            if (signal?.aborted) {
              reject(new Error('Authentication request aborted'));
              return;
            }

            signal?.addEventListener(
              'abort',
              () => {
                reject(new Error('Authentication request aborted'));
              },
              { once: true },
            );
          }),
      ),
    );

    await expect(validateAccessToken('test-token')).rejects.toMatchObject({
      code: 'AUTH_SERVICE_TIMEOUT',
      statusCode: 503,
    });
  });
});

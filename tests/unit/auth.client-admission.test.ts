import { afterEach, describe, expect, it, vi } from 'vitest';

import { authAdmission } from '../../src/integrations/auth/auth-admission.js';
import { validateAccessToken } from '../../src/integrations/auth/auth.client.js';
import { taansHealth } from '../../src/shared/health/dependency-health.js';

function validContext() {
  return {
    userId: '507f1f77bcf86cd799439011',
    sessionId: '550e8400-e29b-41d4-a716-446655440000',
    role: 'user',
    permissions: [],
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
}

function deferred() {
  let resolve: () => void = () => {
    throw new Error('Deferred promise not initialized');
  };

  const promise = new Promise<void>((release) => {
    resolve = release;
  });

  return { promise, resolve };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Authentication client overload protection', () => {
  it('bounds outstanding fetches, reports local rejection, and recovers after completion', async () => {
    const gate = deferred();
    const context = validContext();
    const fetchMock = vi.fn(() =>
      gate.promise.then(() => Response.json({ success: true, data: context })),
    );

    vi.stubGlobal('fetch', fetchMock);

    const before = authAdmission.snapshot();
    const healthBefore = taansHealth.snapshot();
    const requests = Array.from({ length: before.limit }, () =>
      validateAccessToken('synthetic-token'),
    );

    // Attach settlement handlers immediately, even if an assertion fails.
    const settled = Promise.allSettled(requests);

    try {
      expect(fetchMock).toHaveBeenCalledTimes(before.limit);
      expect(authAdmission.snapshot().active).toBe(before.limit);

      await expect(validateAccessToken('another-synthetic-token')).rejects.toMatchObject({
        code: 'AUTH_SERVICE_UNAVAILABLE',
        statusCode: 503,
      });

      expect(fetchMock).toHaveBeenCalledTimes(before.limit);
      expect(authAdmission.snapshot().rejected - before.rejected).toBe(1);
      expect(taansHealth.snapshot().attempts - healthBefore.attempts).toBe(before.limit);
    } finally {
      gate.resolve();
      await settled;
    }

    expect((await settled).every((result) => result.status === 'fulfilled')).toBe(true);
    expect(authAdmission.snapshot().active).toBe(0);

    await expect(validateAccessToken('synthetic-token')).resolves.toEqual(context);
    expect(authAdmission.snapshot().active).toBe(0);
  });

  it('does not reserve capacity for locally rejected credentials', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const before = authAdmission.snapshot();

    await expect(validateAccessToken('invalid token')).rejects.toMatchObject({
      code: 'AUTH_TOKEN_INVALID',
      statusCode: 401,
    });

    expect(authAdmission.snapshot()).toEqual(before);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'AUTH_TOKEN_INVALID', 401],
    [429, 'AUTH_RATE_LIMITED', 429],
    [503, 'AUTH_SERVICE_UNAVAILABLE', 503],
  ] as const)(
    'cancels the unused response body for upstream status %s',
    async (status, code, resultStatus) => {
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        cancel() {
          cancelled = true;
        },
      });
      const response = new Response(stream, { status });

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

      await expect(validateAccessToken('synthetic-token')).rejects.toMatchObject({
        code,
        statusCode: resultStatus,
      });

      expect(cancelled).toBe(true);
      expect(authAdmission.snapshot().active).toBe(0);
    },
  );

  it('preserves the upstream status if response cancellation fails', async () => {
    const stream = new ReadableStream<Uint8Array>({
      cancel() {
        throw new Error('synthetic cleanup error');
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream, { status: 429 })));

    await expect(validateAccessToken('synthetic-token')).rejects.toMatchObject({
      code: 'AUTH_RATE_LIMITED',
      statusCode: 429,
    });
    expect(authAdmission.snapshot().active).toBe(0);
  });

  it('releases capacity after a transport failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('synthetic transport error')));

    await expect(validateAccessToken('synthetic-token')).rejects.toMatchObject({
      code: 'AUTH_SERVICE_UNAVAILABLE',
    });
    expect(authAdmission.snapshot().active).toBe(0);
  });

  it('releases capacity after an invalid successful response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ success: true })));

    await expect(validateAccessToken('synthetic-token')).rejects.toMatchObject({
      code: 'AUTH_INVALID_RESPONSE',
    });
    expect(authAdmission.snapshot().active).toBe(0);
  });
});

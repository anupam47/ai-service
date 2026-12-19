import { afterEach, describe, expect, it, vi } from 'vitest';

import { validateAccessToken } from '../../src/integrations/auth/auth.client.js';
import { taansHealth } from '../../src/shared/health/dependency-health.js';

const token = 'synthetic-access-token';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Taans dependency health instrumentation', () => {
  it('does not count locally rejected credentials as a dependency call', async () => {
    const before = taansHealth.snapshot();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(validateAccessToken('invalid token')).rejects.toMatchObject({
      code: 'AUTH_TOKEN_INVALID',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(taansHealth.snapshot().attempts).toBe(before.attempts);
  });

  it('does not treat an upstream invalid-token response as a dependency outage', async () => {
    const before = taansHealth.snapshot();
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(validateAccessToken(token)).rejects.toMatchObject({
      code: 'AUTH_TOKEN_INVALID',
      statusCode: 401,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const after = taansHealth.snapshot();
    expect(after.status).toBe('healthy');
    expect(after.outcomes.reachable - before.outcomes.reachable).toBe(1);
  });

  it('classifies throttling without automatically retrying', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(validateAccessToken(token)).rejects.toMatchObject({
      code: 'AUTH_RATE_LIMITED',
      statusCode: 429,
    });

    expect(taansHealth.snapshot()).toMatchObject({
      status: 'degraded',
      lastObservation: { outcome: 'rate_limited' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('classifies malformed upstream responses without returning their contents', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ secret: 'private-upstream' })),
    );

    await expect(validateAccessToken(token)).rejects.toMatchObject({
      code: 'AUTH_INVALID_RESPONSE',
      statusCode: 502,
    });

    const snapshot = taansHealth.snapshot();
    expect(snapshot).toMatchObject({
      status: 'unavailable',
      lastObservation: { outcome: 'invalid_response' },
    });
    expect(JSON.stringify(snapshot)).not.toContain('private-upstream');
  });

  it('classifies transport failures and does not leak the error message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('private-network-detail')));

    await expect(validateAccessToken(token)).rejects.toMatchObject({
      code: 'AUTH_SERVICE_UNAVAILABLE',
      statusCode: 503,
    });

    expect(taansHealth.snapshot()).toMatchObject({
      status: 'unavailable',
      lastObservation: { outcome: 'unavailable' },
    });
    expect(JSON.stringify(taansHealth.snapshot())).not.toContain('private-network-detail');
  });

  it('records a timeout with the existing safe error contract', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('aborted')));

    await expect(validateAccessToken(token)).rejects.toMatchObject({
      code: 'AUTH_SERVICE_TIMEOUT',
      statusCode: 503,
    });
    expect(taansHealth.snapshot()).toMatchObject({
      status: 'unavailable',
      lastObservation: { outcome: 'timeout' },
    });
  });

  it('recovers on a valid authentication response without exposing authentication context', async () => {
    const data = {
      userId: '507f1f77bcf86cd799439011',
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      role: 'admin',
      permissions: [],
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ success: true, data })));

    await expect(validateAccessToken(token)).resolves.toEqual(data);

    const snapshot = taansHealth.snapshot();
    expect(snapshot.status).toBe('healthy');

    const serialized = JSON.stringify(snapshot);
    for (const secret of [token, data.userId, data.sessionId]) {
      expect(serialized).not.toContain(secret);
    }
  });
});

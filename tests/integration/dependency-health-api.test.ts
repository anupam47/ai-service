import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';

const endpoint = '/api/v1/metrics';

function authenticateAs(role: string) {
  const fetchMock = vi.fn().mockImplementation(() =>
    Promise.resolve(
      Response.json({
        success: true,
        data: {
          userId: '507f1f77bcf86cd7994390e3',
          sessionId: '550e8400-e29b-41d4-a716-446655440000',
          role,
          permissions: [],
          expiresAt: new Date(Date.now() + 600000).toISOString(),
        },
      }),
    ),
  );

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Protected dependency health telemetry', () => {
  it('does not expose dependency health without authentication', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await request(app).get(endpoint);

    expect(response.status).toBe(401);
    expect(response.text).not.toContain('"dependencies"');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not expose operational dependency health to an ordinary user', async () => {
    const fetchMock = authenticateAs('user');

    const response = await request(app)
      .get(endpoint)
      .set('Authorization', 'Bearer synthetic-token');

    expect(response.status).toBe(403);
    expect(response.text).not.toContain('"dependencies"');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns passive dependency observations without additional upstream calls', async () => {
    const fetchMock = authenticateAs('admin');

    const response = await request(app)
      .get(endpoint)
      .set('Authorization', 'Bearer synthetic-token');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({
      success: true,
      data: {
        dependencies: {
          acceptingTraffic: false,
          mongodb: {
            connectionState: 'disconnected',
            status: 'unavailable',
            probeInFlight: false,
          },
          taans: { status: 'healthy', lastObservation: { outcome: 'reachable' } },
          gemini: {
            configured: Boolean(env.GEMINI_API_KEY),
            status: env.GEMINI_API_KEY ? 'unknown' : 'not_configured',
            attempts: 0,
            lastObservation: null,
          },
        },
        llm: { scope: 'process', quota: { status: 'unavailable' } },
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.text).not.toContain('synthetic-token');
    expect(response.text).not.toContain('507f1f77bcf86cd7994390e3');
    expect(response.text).not.toContain('550e8400-e29b-41d4-a716-446655440000');
  });

  it('keeps public liveness independent and does not initiate external probes', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const health = await request(app).get('/health');
    const ready = await request(app).get('/ready');

    expect(health.status).toBe(200);
    expect(ready.status).toBe(503);
    expect(ready.body).toMatchObject({ dependencies: { mongodb: 'disconnected' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

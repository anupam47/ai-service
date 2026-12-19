import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../src/app.js';
import { runtimeMetrics } from '../../src/shared/metrics/runtime-metrics.js';

function authenticateAs(role: string) {
  const context = {
    userId: '507f1f77bcf86cd799439011',
    sessionId: '550e8400-e29b-41d4-a716-446655440000',
    role,
    permissions: [],
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };

  const fetchMock = vi.fn().mockResolvedValue(Response.json({ success: true, data: context }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  runtimeMetrics.stop();
  vi.unstubAllGlobals();
});

describe('Protected process runtime metrics', () => {
  it('never returns runtime metrics from public health or unauthenticated metrics requests', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.text).not.toContain('"runtime"');
    expect(health.text).not.toContain('"rssBytes"');

    const response = await request(app).get('/api/v1/metrics');
    expect(response.status).toBe(401);
    expect(response.text).not.toContain('"runtime"');
  });

  it('does not expose runtime metrics to a regular authenticated user', async () => {
    authenticateAs('user');

    const response = await request(app)
      .get('/api/v1/metrics')
      .set('Authorization', 'Bearer synthetic-token');

    expect(response.status).toBe(403);
    expect(response.text).not.toContain('"runtime"');
  });

  it('returns runtime metrics alongside existing operational metrics for an administrator', async () => {
    const fetchMock = authenticateAs('admin');

    const response = await request(app)
      .get('/api/v1/metrics')
      .set('Authorization', 'Bearer synthetic-token');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({
      success: true,
      data: {
        runtime: {
          scope: 'process',
          eventLoop: {
            delay: {
              enabled: false,
              sampleCount: 0,
              p95Ms: null,
            },
          },
        },
        dependencies: {
          taans: { status: 'healthy' },
        },
        llm: { scope: 'process' },
      },
    });
    expect(response.text).toContain('"rssBytes"');
    expect(response.text).toContain('"heapLimitBytes"');
    expect(response.text).toContain('"userTimeMs"');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

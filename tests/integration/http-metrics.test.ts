import express, { Router } from 'express';
import pino from 'pino';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { createHttpLogger } from '../../src/shared/logger/http-logger.js';
import { HttpMetricsCollector, httpMetrics } from '../../src/shared/metrics/http-metrics.js';

const endpoint = '/api/v1/metrics';

let nextUser = 1000;

function mockAuthentication(role: string, permissions: string[] = []) {
  nextUser += 1;

  const context = {
    userId: nextUser.toString(16).padStart(24, '0'),
    sessionId: '550e8400-e29b-41d4-a716-446655440000',
    role,
    permissions,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };

  const fetchMock = vi.fn().mockImplementation(() =>
    Promise.resolve(
      Response.json({
        success: true,
        data: context,
      }),
    ),
  );

  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function createInstrumentedApp() {
  const collector = new HttpMetricsCollector();
  const testApp = express();

  testApp.use(createHttpLogger(pino({ level: 'silent' }), collector));
  testApp.use(express.json());

  const interviews = Router();

  interviews.get('/:id', (_req, res) => {
    res.json({ success: true, data: 'private-response-data' });
  });

  interviews.post('/:id/answers', (_req, res) => {
    res.status(201).json({ success: true });
  });

  testApp.use('/api/v1/interviews', interviews);

  testApp.get('/failure', (_req, res) => {
    res.status(503).end();
  });

  testApp.get('/disconnect', (_req, res) => {
    res.destroy();
  });

  testApp.use((_req, res) => {
    res.status(404).end();
  });

  return { testApp, collector };
}

describe('HTTP metrics instrumentation', () => {
  it('aggregates different session IDs under the same registered endpoint template', async () => {
    const { testApp, collector } = createInstrumentedApp();

    await request(testApp).get('/api/v1/interviews/private-session-1?token=private-query-token');
    await request(testApp).get('/api/v1/interviews/private-session-2');

    const snapshot = collector.snapshot();

    expect(snapshot).toMatchObject({
      startedRequests: 2,
      finishedRequests: 2,
      activeRequests: 0,
      statusCodes: { 200: 2 },
      outcomes: { success: 2, client_error: 0, server_error: 0, aborted: 0 },
      endpoints: [
        {
          method: 'GET',
          route: '/api/v1/interviews/:id',
          finishedRequests: 2,
          latency: { observations: 2 },
        },
      ],
    });

    expect(snapshot.latency.averageMs).toBeGreaterThanOrEqual(0);

    const serialized = JSON.stringify(snapshot);

    for (const value of [
      'private-session-1',
      'private-session-2',
      'private-query-token',
      'private-response-data',
    ]) {
      expect(serialized).not.toContain(value);
    }
  });

  it('never records credentials, request IDs, headers or answer bodies as metrics', async () => {
    const { testApp, collector } = createInstrumentedApp();
    const response = await request(testApp)
      .post('/api/v1/interviews/private-session/answers')
      .set('Authorization', 'Bearer private-access-token')
      .set('Cookie', 'refresh=private-refresh-token')
      .set('X-Request-ID', 'private-request-id')
      .send({ answer: 'private-answer', prompt: 'private-prompt' });

    expect(response.status).toBe(201);

    const snapshot = collector.snapshot();
    const serialized = JSON.stringify(snapshot);

    expect(snapshot.endpoints).toMatchObject([
      {
        method: 'POST',
        route: '/api/v1/interviews/:id/answers',
        finishedRequests: 1,
      },
    ]);

    for (const value of [
      'private-access-token',
      'private-refresh-token',
      'private-request-id',
      'private-answer',
      'private-prompt',
      'private-session',
    ]) {
      expect(serialized).not.toContain(value);
    }

    expect(serialized).not.toContain('requestId');
    expect(serialized).not.toContain('headers');
  });

  it('aggregates unknown URLs without creating a series per URL', async () => {
    const { testApp, collector } = createInstrumentedApp();

    await request(testApp).get('/private-random-path-1');
    await request(testApp).get('/private-random-path-2');
    await request(testApp).get('/private-random-path-3');

    expect(collector.snapshot()).toMatchObject({
      statusCodes: { 404: 3 },
      outcomes: { client_error: 3 },
      endpoints: [{ method: 'GET', route: 'unresolved', finishedRequests: 3 }],
    });

    expect(JSON.stringify(collector.snapshot())).not.toContain('private-random-path');
  });

  it('records server errors exactly once', async () => {
    const { testApp, collector } = createInstrumentedApp();

    await request(testApp).get('/failure');

    expect(collector.snapshot()).toMatchObject({
      startedRequests: 1,
      finishedRequests: 1,
      activeRequests: 0,
      statusCodes: { 503: 1 },
      outcomes: { server_error: 1 },
      endpoints: [{ method: 'GET', route: '/failure', finishedRequests: 1 }],
    });
  });

  it('releases active requests when a client connection is aborted', async () => {
    const { testApp, collector } = createInstrumentedApp();

    await expect(request(testApp).get('/disconnect')).rejects.toThrow();

    await vi.waitFor(() => {
      expect(collector.snapshot().finishedRequests).toBe(1);
    });

    expect(collector.snapshot()).toMatchObject({
      startedRequests: 1,
      finishedRequests: 1,
      activeRequests: 0,
      statusCodes: {},
      outcomes: { success: 0, server_error: 0, aborted: 1 },
    });
  });
});

describe('Protected operational metrics endpoint', () => {
  it('rejects unauthenticated access without calling Taans', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    const response = await request(app).get(endpoint).set('X-Role', 'admin');

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'AUTH_TOKEN_MISSING' },
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed authorization headers', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    const response = await request(app).get(endpoint).set('Authorization', 'Basic invalid-token');

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'AUTH_HEADER_INVALID' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['user', 'unknown', 'ADMIN'])(
    'rejects an unauthorized role %s even if it claims a metrics permission',
    async (role) => {
      mockAuthentication(role, ['metrics:read']);

      const response = await request(app)
        .get(endpoint)
        .set('Authorization', 'Bearer test-token')
        .set('X-Role', 'admin');

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({
        success: false,
        error: { code: 'AUTH_ROLE_FORBIDDEN' },
      });
      expect(response.body).not.toHaveProperty('data');
      expect(response.headers['cache-control']).toBe('no-store');
    },
  );

  it.each(['admin', 'superadmin', 'owner'])(
    'allows a verified privileged role %s',
    async (role) => {
      const fetchMock = mockAuthentication(role);

      const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        success: true,
        data: {
          scope: 'process',
          startedRequests: expect.any(Number) as unknown,
          finishedRequests: expect.any(Number) as unknown,
          activeRequests: expect.any(Number) as unknown,
          latency: {
            observations: expect.any(Number) as unknown,
          },
          endpoints: expect.any(Array) as unknown,
        },
      });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers.ratelimit).toBeDefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it('returns actual process counters and includes the current snapshot request as active', async () => {
    const baseline = httpMetrics.snapshot();

    await request(app).get('/health');
    await request(app).get('/private-nonexistent-metrics-path?secret=private-query-value');

    mockAuthentication('admin');

    const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      data: {
        startedRequests: baseline.startedRequests + 3,
        finishedRequests: baseline.finishedRequests + 2,
        activeRequests: baseline.activeRequests + 1,
        outcomes: {
          success: baseline.outcomes.success + 1,
          client_error: baseline.outcomes.client_error + 1,
        },
      },
    });

    const serialized = JSON.stringify(response.body);

    expect(serialized).not.toContain('private-nonexistent-metrics-path');
    expect(serialized).not.toContain('private-query-value');
    expect(serialized).not.toContain('test-token');
    expect(serialized).not.toContain('userId');
    expect(serialized).not.toContain('sessionId');
    expect(serialized).not.toContain('requestId');

    expect(httpMetrics.snapshot().activeRequests).toBe(baseline.activeRequests);
  });

  it.each([
    [401, 401, 'AUTH_TOKEN_INVALID'],
    [429, 429, 'AUTH_RATE_LIMITED'],
    [503, 503, 'AUTH_SERVICE_UNAVAILABLE'],
  ] as const)('fails closed when Taans returns HTTP %s', async (upstreamStatus, status, code) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: upstreamStatus })),
    );

    const response = await request(app).get(endpoint).set('Authorization', 'Bearer invalid-token');

    expect(response.status).toBe(status);
    expect(response.body).toMatchObject({ success: false, error: { code } });
    expect(response.body).not.toHaveProperty('data');
  });

  it('enforces the configured general API rate limit for privileged callers', async () => {
    mockAuthentication('admin');

    for (let index = 0; index < env.API_RATE_LIMIT_MAX; index += 1) {
      const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

      expect(response.status).toBe(200);
    }

    const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(429);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'RATE_LIMIT_EXCEEDED' },
    });
    expect(response.body).not.toHaveProperty('data');
  });
});

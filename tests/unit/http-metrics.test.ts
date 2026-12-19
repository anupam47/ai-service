import { describe, expect, it } from 'vitest';

import {
  getRequestOutcome,
  HTTP_LATENCY_BUCKETS_MS,
  HttpMetricsCollector,
  MAX_HTTP_ENDPOINT_SERIES,
} from '../../src/shared/metrics/http-metrics.js';

describe('HttpMetricsCollector', () => {
  it('returns an empty process-local snapshot', () => {
    const snapshot = new HttpMetricsCollector().snapshot();

    expect(snapshot).toMatchObject({
      scope: 'process',
      startedRequests: 0,
      finishedRequests: 0,
      activeRequests: 0,
      outcomes: { success: 0, client_error: 0, server_error: 0, aborted: 0 },
      statusCodes: {},
      latency: {
        observations: 0,
        averageMs: null,
        maxMs: null,
        p50Ms: null,
        p95Ms: null,
        p99Ms: null,
      },
      endpoints: [],
      overflowEndpointRequests: 0,
    });
    expect(snapshot.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(snapshot.latencyBuckets).toHaveLength(HTTP_LATENCY_BUCKETS_MS.length + 1);
    expect(snapshot.latencyBuckets.every((bucket) => bucket.count === 0)).toBe(true);
  });

  it('tracks concurrent requests until they finish', () => {
    const metrics = new HttpMetricsCollector();
    const first = metrics.beginRequest('GET');
    const second = metrics.beginRequest('POST');

    expect(metrics.snapshot()).toMatchObject({
      startedRequests: 2,
      finishedRequests: 0,
      activeRequests: 2,
    });

    first({ route: '/health', statusCode: 200, durationMs: 10, aborted: false });

    expect(metrics.snapshot()).toMatchObject({
      startedRequests: 2,
      finishedRequests: 1,
      activeRequests: 1,
    });

    second({ route: '/api/v1/interviews', statusCode: 201, durationMs: 30, aborted: false });

    expect(metrics.snapshot()).toMatchObject({
      startedRequests: 2,
      finishedRequests: 2,
      activeRequests: 0,
      outcomes: { success: 2, client_error: 0, server_error: 0, aborted: 0 },
      statusCodes: { 200: 1, 201: 1 },
    });
  });

  it('counts each request completion only once', () => {
    const metrics = new HttpMetricsCollector();
    const finish = metrics.beginRequest('GET');

    finish({ route: '/health', statusCode: 200, durationMs: 10, aborted: false });
    finish({ route: '/health', statusCode: null, durationMs: 12, aborted: true });

    expect(metrics.snapshot()).toMatchObject({
      startedRequests: 1,
      finishedRequests: 1,
      activeRequests: 0,
      outcomes: { success: 1, client_error: 0, server_error: 0, aborted: 0 },
      statusCodes: { 200: 1 },
      latency: { observations: 1, averageMs: 10, maxMs: 10 },
    });
  });

  it.each([
    [200, 'success'],
    [201, 'success'],
    [204, 'success'],
    [304, 'success'],
    [400, 'client_error'],
    [401, 'client_error'],
    [403, 'client_error'],
    [404, 'client_error'],
    [429, 'client_error'],
    [500, 'server_error'],
    [503, 'server_error'],
    [null, 'server_error'],
  ] as const)('classifies status %s as %s', (statusCode, expectedOutcome) => {
    expect(getRequestOutcome(statusCode, false)).toBe(expectedOutcome);

    const metrics = new HttpMetricsCollector();

    metrics.beginRequest('GET')({
      route: '/health',
      statusCode,
      durationMs: 10,
      aborted: false,
    });

    const snapshot = metrics.snapshot();

    expect(snapshot.outcomes[expectedOutcome]).toBe(1);
    expect(snapshot.finishedRequests).toBe(1);
  });

  it.each([null, 200, 503])(
    'counts an aborted request separately from HTTP status %s',
    (statusCode) => {
      const metrics = new HttpMetricsCollector();

      metrics.beginRequest('GET')({
        route: '/health',
        statusCode,
        durationMs: 10,
        aborted: true,
      });

      expect(metrics.snapshot()).toMatchObject({
        finishedRequests: 1,
        activeRequests: 0,
        outcomes: { success: 0, client_error: 0, server_error: 0, aborted: 1 },
        statusCodes: {},
        latency: { observations: 1, averageMs: 10 },
      });
    },
  );

  it.each([-1, 99, 600, 200.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'does not store invalid status codes',
    (statusCode) => {
      const metrics = new HttpMetricsCollector();

      metrics.beginRequest('GET')({
        route: '/health',
        statusCode,
        durationMs: 1,
        aborted: false,
      });

      expect(metrics.snapshot()).toMatchObject({
        outcomes: { success: 0, server_error: 1 },
        statusCodes: {},
      });
    },
  );

  it('calculates average, maximum and bounded percentile estimates', () => {
    const metrics = new HttpMetricsCollector();

    for (const durationMs of [5, 10, 26, 50, 110, 200, 1250, 1600, 4000, 6000]) {
      metrics.beginRequest('GET')({
        route: '/health',
        statusCode: 200,
        durationMs,
        aborted: false,
      });
    }

    const snapshot = metrics.snapshot();

    expect(snapshot.latency).toEqual({
      observations: 10,
      averageMs: 1325.1,
      maxMs: 6000,
      p50Ms: 250,
      p95Ms: 6000,
      p99Ms: 6000,
    });

    expect(snapshot.latencyBuckets.find((bucket) => bucket.upperBoundMs === 5)?.count).toBe(1);
    expect(snapshot.latencyBuckets.find((bucket) => bucket.upperBoundMs === 50)?.count).toBe(2);
    expect(snapshot.latencyBuckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(10);
    expect(snapshot.endpoints[0]?.latency).toEqual(snapshot.latency);
  });

  it('handles overflow latency without storing individual request durations', () => {
    const metrics = new HttpMetricsCollector();

    metrics.beginRequest('POST')({
      route: '/api/v1/interviews',
      statusCode: 200,
      durationMs: 150000,
      aborted: false,
    });

    expect(metrics.snapshot().latency).toMatchObject({
      averageMs: 150000,
      maxMs: 150000,
      p50Ms: 150000,
      p95Ms: 150000,
      p99Ms: 150000,
    });
    expect(metrics.snapshot().latencyBuckets.at(-1)).toEqual({
      upperBoundMs: null,
      count: 1,
    });
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])(
    'normalizes an invalid request duration',
    (durationMs) => {
      const metrics = new HttpMetricsCollector();

      metrics.beginRequest('GET')({
        route: '/health',
        statusCode: 200,
        durationMs,
        aborted: false,
      });

      expect(metrics.snapshot().latency).toMatchObject({ averageMs: 0, maxMs: 0 });
    },
  );

  it('aggregates endpoint metrics by registered template and method', () => {
    const metrics = new HttpMetricsCollector();

    for (const method of ['GET', 'GET', 'POST']) {
      metrics.beginRequest(method)({
        route: '/api/v1/interviews/:id/report',
        statusCode: 200,
        durationMs: 10,
        aborted: false,
      });
    }

    expect(metrics.snapshot().endpoints).toMatchObject([
      { method: 'GET', route: '/api/v1/interviews/:id/report', finishedRequests: 2 },
      { method: 'POST', route: '/api/v1/interviews/:id/report', finishedRequests: 1 },
    ]);
  });

  it.each([
    '/private?secret=private-query-value',
    '/private#fragment',
    '/invalid route',
    '/path\nprivate',
    `/${'a'.repeat(161)}`,
    '',
  ])('does not retain an unsuitable route label', (route) => {
    const metrics = new HttpMetricsCollector();

    metrics.beginRequest('UNEXPECTED')({
      route,
      statusCode: 404,
      durationMs: 2,
      aborted: false,
    });

    expect(metrics.snapshot().endpoints).toMatchObject([
      { method: 'OTHER', route: 'unresolved', finishedRequests: 1 },
    ]);
  });

  it('bounds endpoint series and retains global counts for overflow requests', () => {
    const metrics = new HttpMetricsCollector(2);

    for (const route of ['/one', '/two', '/three', '/four', '/one']) {
      metrics.beginRequest('GET')({
        route,
        statusCode: 200,
        durationMs: 1,
        aborted: false,
      });
    }

    const snapshot = metrics.snapshot();

    expect(snapshot.endpoints).toMatchObject([
      { method: 'GET', route: '/one', finishedRequests: 2 },
      { method: 'GET', route: '/two', finishedRequests: 1 },
    ]);
    expect(snapshot.overflowEndpointRequests).toBe(2);
    expect(snapshot.finishedRequests).toBe(5);
    expect(snapshot.statusCodes).toEqual({ 200: 5 });
    expect(snapshot.latency.observations).toBe(5);
  });

  it('caps the default number of endpoint series', () => {
    const metrics = new HttpMetricsCollector();

    for (let index = 0; index < MAX_HTTP_ENDPOINT_SERIES + 10; index += 1) {
      metrics.beginRequest('GET')({
        route: `/route-${String(index)}`,
        statusCode: 200,
        durationMs: 1,
        aborted: false,
      });
    }

    expect(metrics.snapshot().endpoints).toHaveLength(MAX_HTTP_ENDPOINT_SERIES);
    expect(metrics.snapshot().overflowEndpointRequests).toBe(10);
  });

  it.each([0, -1, 1.5, MAX_HTTP_ENDPOINT_SERIES + 1, Number.NaN])(
    'rejects an invalid endpoint series limit',
    (limit) => {
      expect(() => new HttpMetricsCollector(limit)).toThrow(RangeError);
    },
  );

  it('returns independent snapshots that cannot mutate stored metrics', () => {
    const metrics = new HttpMetricsCollector();

    metrics.beginRequest('GET')({
      route: '/health',
      statusCode: 200,
      durationMs: 10,
      aborted: false,
    });

    const snapshot = metrics.snapshot();

    snapshot.outcomes.success = 999;
    snapshot.statusCodes['200'] = 999;
    snapshot.latency.averageMs = 999;
    snapshot.latencyBuckets.length = 0;
    snapshot.endpoints.length = 0;

    const next = metrics.snapshot();

    expect(next.outcomes.success).toBe(1);
    expect(next.statusCodes['200']).toBe(1);
    expect(next.latency.averageMs).toBe(10);
    expect(next.latencyBuckets).toHaveLength(HTTP_LATENCY_BUCKETS_MS.length + 1);
    expect(next.endpoints).toHaveLength(1);
  });

  it('does not share counters between collector instances', () => {
    const first = new HttpMetricsCollector();
    const second = new HttpMetricsCollector();

    first.beginRequest('GET')({
      route: '/health',
      statusCode: 200,
      durationMs: 1,
      aborted: false,
    });

    expect(first.snapshot().finishedRequests).toBe(1);
    expect(second.snapshot().finishedRequests).toBe(0);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';

import { RuntimeMetrics } from '../../src/shared/metrics/runtime-metrics.js';

const metrics = new RuntimeMetrics();

afterEach(() => {
  metrics.stop();
});

describe('Process runtime metrics', () => {
  it('reports process memory and CPU usage with explicit units', () => {
    const snapshot = metrics.snapshot();

    expect(snapshot.scope).toBe('process');
    expect(snapshot.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(snapshot.memory.rssBytes).toBeGreaterThan(0);
    expect(snapshot.memory.heapUsedBytes).toBeGreaterThan(0);
    expect(snapshot.memory.heapTotalBytes).toBeGreaterThan(0);
    expect(snapshot.memory.heapLimitBytes).toBeGreaterThan(0);
    expect(snapshot.memory.externalBytes).toBeGreaterThanOrEqual(0);
    expect(snapshot.memory.arrayBuffersBytes).toBeGreaterThanOrEqual(0);
    expect(snapshot.cpu.userTimeMs).toBeGreaterThanOrEqual(0);
    expect(snapshot.cpu.systemTimeMs).toBeGreaterThanOrEqual(0);

    for (const value of Object.values(snapshot.memory)) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it('does not start event-loop sampling merely by creating a collector', () => {
    expect(metrics.snapshot().eventLoop.delay).toEqual({
      enabled: false,
      samplingResolutionMs: 20,
      sampleCount: 0,
      meanMs: null,
      p50Ms: null,
      p95Ms: null,
      p99Ms: null,
      maxMs: null,
    });
  });

  it('does not report invented delay percentiles before sampling begins', () => {
    metrics.start();

    expect(metrics.snapshot().eventLoop.delay).toMatchObject({
      enabled: true,
      sampleCount: 0,
      meanMs: null,
      p95Ms: null,
      maxMs: null,
    });
  });

  it('reports real delay samples and preserves them across repeated starts and reads', async () => {
    metrics.start();

    await vi.waitFor(
      () => {
        expect(metrics.snapshot().eventLoop.delay.sampleCount).toBeGreaterThan(0);
      },
      { timeout: 3000, interval: 50 },
    );

    const first = metrics.snapshot().eventLoop.delay;
    metrics.start();
    const second = metrics.snapshot().eventLoop.delay;

    expect(second.sampleCount).toBeGreaterThanOrEqual(first.sampleCount);

    for (const value of [second.meanMs, second.p50Ms, second.p95Ms, second.p99Ms, second.maxMs]) {
      expect(typeof value).toBe('number');

      if (typeof value === 'number') {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('stops sampling idempotently and allows a fresh sampling lifecycle', () => {
    metrics.start();
    metrics.stop();
    metrics.stop();

    expect(metrics.snapshot().eventLoop.delay).toMatchObject({
      enabled: false,
      sampleCount: 0,
      p95Ms: null,
    });

    metrics.start();

    expect(metrics.snapshot().eventLoop.delay).toMatchObject({
      enabled: true,
      sampleCount: 0,
      p95Ms: null,
    });
  });
});

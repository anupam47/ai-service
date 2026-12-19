import { describe, expect, it } from 'vitest';

import { DependencyHealth } from '../../src/shared/health/dependency-health.js';

describe('Dependency health observations', () => {
  it('starts unknown without fabricating a successful probe', () => {
    expect(new DependencyHealth().snapshot()).toMatchObject({
      status: 'unknown',
      attempts: 0,
      completed: 0,
      active: 0,
      lastObservation: null,
      observationAgeMs: null,
      stale: false,
    });
  });

  it('records one completion per observed operation', () => {
    let now = 0;
    const health = new DependencyHealth(
      () => now,
      () => 0,
    );
    const finish = health.begin();

    expect(health.snapshot().active).toBe(1);
    now = 50;
    finish('reachable');
    finish('timeout');

    expect(health.snapshot()).toMatchObject({
      status: 'healthy',
      attempts: 1,
      completed: 1,
      active: 0,
      outcomes: { reachable: 1, timeout: 0 },
      lastObservation: {
        outcome: 'reachable',
        observedAt: '1970-01-01T00:00:00.000Z',
        durationMs: 50,
      },
    });
  });

  it('classifies rate limiting as degraded and recovers on a later success', () => {
    const health = new DependencyHealth();
    health.begin()('rate_limited');
    expect(health.snapshot().status).toBe('degraded');
    health.begin()('reachable');
    expect(health.snapshot()).toMatchObject({
      status: 'healthy',
      outcomes: { rate_limited: 1, reachable: 1 },
    });
  });

  it.each(['timeout', 'unavailable', 'invalid_response'] as const)(
    'classifies %s as unavailable',
    (outcome) => {
      const health = new DependencyHealth();
      health.begin()(outcome);
      expect(health.snapshot()).toMatchObject({
        status: 'unavailable',
        lastObservation: { outcome },
      });
    },
  );

  it('does not let a late older failure overwrite a newer result', () => {
    const health = new DependencyHealth();
    const first = health.begin();
    const second = health.begin();

    second('reachable');
    first('timeout');

    expect(health.snapshot()).toMatchObject({
      status: 'healthy',
      completed: 2,
      outcomes: { reachable: 1, timeout: 1 },
      lastObservation: { outcome: 'reachable' },
    });
  });

  it('reports stale observations as unknown rather than healthy', () => {
    let now = 0;
    const health = new DependencyHealth(() => now);
    health.begin()('reachable');
    now = 300000;

    expect(health.snapshot()).toMatchObject({
      status: 'unknown',
      stale: true,
      observationAgeMs: 300000,
      lastObservation: { outcome: 'reachable' },
    });

    health.begin()('reachable');
    expect(health.snapshot()).toMatchObject({ status: 'healthy', stale: false });
  });

  it('invalidates past and outstanding observations while preserving counters', () => {
    const health = new DependencyHealth();
    health.begin()('reachable');
    const outstanding = health.begin();

    health.invalidate();
    outstanding('reachable');

    expect(health.snapshot()).toMatchObject({
      status: 'unknown',
      lastObservation: null,
      completed: 2,
      outcomes: { reachable: 2 },
    });

    health.begin()('reachable');
    expect(health.snapshot().status).toBe('healthy');
  });

  it('returns snapshots without sharing mutable counters or observations', () => {
    const health = new DependencyHealth();
    health.begin()('reachable');
    const snapshot = health.snapshot();
    snapshot.outcomes.reachable = 99;

    if (snapshot.lastObservation) {
      snapshot.lastObservation.outcome = 'timeout';
    }

    expect(health.snapshot()).toMatchObject({
      outcomes: { reachable: 1 },
      lastObservation: { outcome: 'reachable' },
    });
  });
});

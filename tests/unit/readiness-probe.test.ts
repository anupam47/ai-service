import { afterEach, describe, expect, it, vi } from 'vitest';

import { DependencyHealth } from '../../src/shared/health/dependency-health.js';
import { ReadinessProbe } from '../../src/shared/health/readiness-probe.js';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let release: () => void = () => {
    throw new Error('Deferred resolver not initialized');
  };

  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { promise, resolve: release };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Single-flight readiness probes', () => {
  it('coalesces concurrent callers into one actual ping', async () => {
    const health = new DependencyHealth();
    const probe = new ReadinessProbe(health);
    const pending = deferred();
    const ping = vi.fn(() => pending.promise);

    const requests = [probe.check(ping, 1000), probe.check(ping, 1000), probe.check(ping, 1000)];

    expect(ping).toHaveBeenCalledTimes(1);
    expect(probe.isInFlight()).toBe(true);

    pending.resolve();

    await expect(Promise.all(requests)).resolves.toEqual([true, true, true]);
    expect(probe.isInFlight()).toBe(false);
    expect(health.snapshot()).toMatchObject({ status: 'healthy', attempts: 1, completed: 1 });
  });

  it('returns false on timeout without launching more pings until the driver settles', async () => {
    vi.useFakeTimers();
    const health = new DependencyHealth();
    const probe = new ReadinessProbe(health);
    const pending = deferred();
    const ping = vi.fn(() => pending.promise);

    const first = probe.check(ping, 100);
    await vi.advanceTimersByTimeAsync(100);

    await expect(first).resolves.toBe(false);
    await expect(probe.check(ping, 100)).resolves.toBe(false);

    expect(ping).toHaveBeenCalledTimes(1);
    expect(probe.isInFlight()).toBe(true);
    expect(health.snapshot()).toMatchObject({ status: 'unavailable', outcomes: { timeout: 1 } });

    pending.resolve();
    await Promise.resolve();
    expect(probe.isInFlight()).toBe(false);
    expect(health.snapshot().status).toBe('unavailable');

    await expect(probe.check(() => Promise.resolve(), 100)).resolves.toBe(true);
    expect(health.snapshot().status).toBe('healthy');
  });

  it('honors a shorter concurrent caller deadline without marking the shared ping failed', async () => {
    vi.useFakeTimers();
    const health = new DependencyHealth();
    const probe = new ReadinessProbe(health);
    const pending = deferred();
    const ping = vi.fn(() => pending.promise);

    const first = probe.check(ping, 1000);
    const second = probe.check(ping, 100);
    await vi.advanceTimersByTimeAsync(100);

    await expect(second).resolves.toBe(false);
    expect(health.snapshot().active).toBe(1);
    expect(ping).toHaveBeenCalledTimes(1);

    pending.resolve();

    await expect(first).resolves.toBe(true);
    expect(health.snapshot()).toMatchObject({ status: 'healthy', outcomes: { timeout: 0 } });
  });

  it('invalidates outstanding pings on disconnect without a stale success after reconnect', async () => {
    const health = new DependencyHealth();
    const probe = new ReadinessProbe(health);
    const pending = deferred();

    const first = probe.check(() => pending.promise, 1000);
    probe.invalidate();

    await expect(first).resolves.toBe(false);
    expect(probe.isInFlight()).toBe(false);
    expect(health.snapshot().status).toBe('unknown');

    const second = deferred();
    const secondCheck = probe.check(() => second.promise, 1000);
    pending.resolve();
    await Promise.resolve();

    expect(probe.isInFlight()).toBe(true);
    expect(health.snapshot().status).toBe('unknown');

    second.resolve();
    await expect(secondCheck).resolves.toBe(true);
    expect(health.snapshot().status).toBe('healthy');
  });

  it('reports driver rejection and allows the next request to retry the read-only probe', async () => {
    const health = new DependencyHealth();
    const probe = new ReadinessProbe(health);

    await expect(probe.check(() => Promise.reject(new Error('private')), 1000)).resolves.toBe(
      false,
    );
    expect(health.snapshot()).toMatchObject({
      status: 'unavailable',
      lastObservation: { outcome: 'unavailable' },
    });

    await expect(probe.check(() => Promise.resolve(), 1000)).resolves.toBe(true);
    expect(health.snapshot().status).toBe('healthy');
  });

  it.each([0, -1, NaN, Infinity, 1.5, 2_147_483_648])(
    'rejects invalid timeout %s without issuing a ping',
    async (timeout) => {
      const probe = new ReadinessProbe(new DependencyHealth());
      const ping = vi.fn(() => Promise.resolve());

      await expect(probe.check(ping, timeout)).resolves.toBe(false);
      expect(ping).not.toHaveBeenCalled();
    },
  );
});

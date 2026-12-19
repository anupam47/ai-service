import { describe, expect, it } from 'vitest';

import { AuthAdmission } from '../../src/integrations/auth/auth-admission.js';

function acquire(admission: AuthAdmission): () => void {
  const release = admission.tryAcquire();

  if (!release) {
    throw new Error('Expected available authentication capacity');
  }

  return release;
}

describe('Authentication admission control', () => {
  it('rejects overload without accumulating waiting requests', () => {
    const admission = new AuthAdmission(2);
    const first = acquire(admission);
    const second = acquire(admission);

    expect(admission.tryAcquire()).toBeNull();
    expect(admission.tryAcquire()).toBeNull();
    expect(admission.snapshot()).toEqual({ limit: 2, active: 2, rejected: 2 });

    first();
    const third = acquire(admission);

    expect(admission.snapshot()).toEqual({ limit: 2, active: 2, rejected: 2 });

    second();
    third();

    expect(admission.snapshot().active).toBe(0);
  });

  it('never releases the capacity of another request on duplicate cleanup', () => {
    const admission = new AuthAdmission(1);
    const first = acquire(admission);
    first();

    const second = acquire(admission);
    first();

    expect(admission.snapshot().active).toBe(1);
    expect(admission.tryAcquire()).toBeNull();

    second();

    expect(admission.snapshot().active).toBe(0);
  });

  it('does not expose mutable internal counters', () => {
    const admission = new AuthAdmission(2);
    const snapshot = admission.snapshot();
    snapshot.active = 100;

    expect(admission.snapshot().active).toBe(0);
  });

  it.each([0, -1, NaN, Infinity, 1.5])('rejects an invalid concurrency limit: %s', (limit) => {
    expect(() => new AuthAdmission(limit)).toThrow(RangeError);
  });
});

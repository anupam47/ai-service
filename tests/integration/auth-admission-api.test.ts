import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../src/app.js';
import { authAdmission } from '../../src/integrations/auth/auth-admission.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('API authentication admission protection', () => {
  it('rejects overloaded authentication safely without affecting public liveness', async () => {
    const releases: (() => void)[] = [];
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    try {
      for (let index = 0; index < authAdmission.snapshot().limit; index += 1) {
        const release = authAdmission.tryAcquire();

        if (!release) {
          throw new Error('Expected available authentication capacity');
        }

        releases.push(release);
      }

      const response = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer synthetic-token');

      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'AUTH_SERVICE_UNAVAILABLE',
          message: 'Authentication service unavailable',
        },
      });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(fetchMock).not.toHaveBeenCalled();

      const health = await request(app).get('/health');
      expect(health.status).toBe(200);
    } finally {
      for (const release of releases) {
        release();
      }
    }

    expect(authAdmission.snapshot().active).toBe(0);
  });

  it('includes bounded admission counters in protected operational metrics', async () => {
    const context = {
      userId: '507f1f77bcf86cd799439011',
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      role: 'admin',
      permissions: [],
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    };

    const fetchMock = vi.fn().mockResolvedValue(Response.json({ success: true, data: context }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await request(app)
      .get('/api/v1/metrics')
      .set('Authorization', 'Bearer synthetic-token');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      data: {
        dependencies: {
          taans: {
            admission: authAdmission.snapshot(),
          },
        },
      },
    });
    expect(response.text).not.toContain('synthetic-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

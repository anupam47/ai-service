import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../src/app.js';

const endpoint = '/api/v1/metrics';

function mockAuthentication(role: string): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() =>
      Promise.resolve(
        Response.json({
          success: true,
          data: {
            userId: '507f1f77bcf86cd7994390e1',
            sessionId: '550e8400-e29b-41d4-a716-446655440000',
            role,
            permissions: [],
            expiresAt: new Date(Date.now() + 600000).toISOString(),
          },
        }),
      ),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LLM metrics API', () => {
  it('does not expose usage without authentication', async () => {
    const response = await request(app).get(endpoint);

    expect(response.status).toBe(401);
    expect(response.text).not.toContain('"llm"');
  });

  it('does not expose usage to a normal user', async () => {
    mockAuthentication('user');

    const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

    expect(response.status).toBe(403);
    expect(response.text).not.toContain('"llm"');
  });

  it.each(['admin', 'superadmin', 'owner'])(
    'returns only aggregate LLM telemetry to role %s even without MongoDB',
    async (role) => {
      mockAuthentication(role);

      const response = await request(app).get(endpoint).set('Authorization', 'Bearer test-token');

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        success: true,
        data: {
          llm: {
            scope: 'process',
            total: {
              generationAttempts: 0,
              providerResponses: 0,
              tokenUsage: { total: { tokens: 0, observations: 0 } },
            },
            operations: {
              question_generation: {},
              adaptive_question_generation: {},
              answer_evaluation: {},
              report_generation: {},
              other: {},
            },
            quota: { status: 'unavailable' },
          },
        },
      });
      expect(response.text).not.toContain('test-token');
      expect(response.text).not.toContain('507f1f77bcf86cd7994390e1');
      expect(response.text).not.toContain('550e8400-e29b-41d4-a716-446655440000');
    },
  );
});

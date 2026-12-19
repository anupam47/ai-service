import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { AppError } from '../../src/shared/errors/app-error.js';
import { createHttpLogger } from '../../src/shared/logger/http-logger.js';
import { logger } from '../../src/shared/logger/logger.js';
import { errorHandler } from '../../src/shared/middlewares/error-handler.middleware.js';

interface LogRecord {
  level: number;
  event?: string;
  requestId?: string;
  method?: string;
  route?: string;
  statusCode?: number | null;
  durationMs?: number;
  outcome?: string;
  msg?: string;
}

const uuidV4Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function createTestApp() {
  const records: LogRecord[] = [];
  const parentLogger = pino(
    { level: 'trace' },
    {
      write(message: string): void {
        records.push(JSON.parse(message) as LogRecord);
      },
    },
  );
  const testApp = express();

  testApp.use(createHttpLogger(parentLogger));
  testApp.use(express.json({ limit: '1kb' }));

  testApp.get('/ok', (req, res) => {
    req.log.info({ event: 'test_request_context' }, 'Request context');

    res.json({ ok: true });
  });

  testApp.post('/private/:id', (_req, res) => {
    res.setHeader('Set-Cookie', 'test=private-response-cookie');
    res.json({ ok: true, data: 'private-response-data' });
  });

  testApp.get('/status/:status', (req, res) => {
    res.status(Number(req.params.status)).end();
  });

  testApp.get('/unexpected-error', () => {
    throw Object.assign(new Error('private-unexpected-error-message'), {
      name: 'MongoServerError',
      code: 13,
    });
  });

  testApp.get('/application-error', () => {
    throw new AppError('SERVICE_UNAVAILABLE', 503, 'Service temporarily unavailable');
  });

  testApp.get('/interrupted', (_req, res, next) => {
    res.write('partial');
    next(new Error('private-stream-error'));
  });

  testApp.get('/abort', (_req, res) => {
    res.destroy();
  });

  testApp.use(errorHandler);

  const completed = () => records.filter((record) => record.event === 'http_request_completed');

  return { testApp, records, completed };
}

describe('HTTP request correlation and logging', () => {
  it('returns a unique server-generated request ID on each request', async () => {
    const { testApp, completed } = createTestApp();
    const [first, second] = await Promise.all([
      request(testApp).get('/ok'),
      request(testApp).get('/ok'),
    ]);

    expect(first.headers['x-request-id']).toMatch(uuidV4Pattern);
    expect(second.headers['x-request-id']).toMatch(uuidV4Pattern);
    expect(first.headers['x-request-id']).not.toBe(second.headers['x-request-id']);
    expect(completed()).toHaveLength(2);
    expect(completed().map((record) => record.requestId)).toEqual(
      expect.arrayContaining([first.headers['x-request-id'], second.headers['x-request-id']]),
    );
  });

  it('does not trust or log a caller-supplied request ID', async () => {
    const { testApp, records } = createTestApp();
    const response = await request(testApp)
      .get('/ok')
      .set('X-Request-ID', 'private-spoofed-request-id');

    expect(response.headers['x-request-id']).toMatch(uuidV4Pattern);
    expect(JSON.stringify(records)).not.toContain('private-spoofed-request-id');
  });

  it('uses the same request ID in request-scoped logs and completion logs', async () => {
    const { testApp, records, completed } = createTestApp();
    const response = await request(testApp).get('/ok');

    expect(records.find((record) => record.event === 'test_request_context')).toMatchObject({
      requestId: response.headers['x-request-id'],
    });
    expect(completed()).toHaveLength(1);
    expect(completed()[0]).toMatchObject({
      requestId: response.headers['x-request-id'],
      method: 'GET',
      route: '/ok',
      statusCode: 200,
      outcome: 'success',
      level: 30,
      msg: 'HTTP request completed',
    });
    expect(completed()[0]?.durationMs).toBeGreaterThanOrEqual(0);
    expect(completed()[0]?.durationMs).toBeLessThan(Number.POSITIVE_INFINITY);
  });

  it('logs a route template without headers, query values, concrete IDs or bodies', async () => {
    const { testApp, records, completed } = createTestApp();
    const response = await request(testApp)
      .post('/private/private-session-id?search=private-query&apiKey=private-query-key')
      .set('Authorization', 'Bearer private-access-token')
      .set('Cookie', 'refresh=private-refresh-token')
      .set('X-Api-Key', 'private-header-api-key')
      .send({
        answer: 'private-candidate-answer',
        prompt: 'private-ai-prompt',
      });

    expect(response.status).toBe(200);
    expect(completed()[0]).toMatchObject({
      requestId: response.headers['x-request-id'],
      method: 'POST',
      route: '/private/:id',
      statusCode: 200,
    });

    const logged = JSON.stringify(records);

    for (const secret of [
      'private-session-id',
      'private-query',
      'private-query-key',
      'private-access-token',
      'private-refresh-token',
      'private-header-api-key',
      'private-candidate-answer',
      'private-ai-prompt',
      'private-response-cookie',
      'private-response-data',
    ]) {
      expect(logged).not.toContain(secret);
    }
    expect(completed()[0]).not.toHaveProperty('req');
    expect(completed()[0]).not.toHaveProperty('res');
    expect(completed()[0]).not.toHaveProperty('err');
  });

  it.each([
    [201, 'success', 30],
    [204, 'success', 30],
    [400, 'client_error', 40],
    [401, 'client_error', 40],
    [403, 'client_error', 40],
    [404, 'client_error', 40],
    [429, 'client_error', 40],
    [500, 'server_error', 50],
    [503, 'server_error', 50],
  ])(
    'classifies HTTP status %i with the right outcome and log level',
    async (status, outcome, level) => {
      const { testApp, completed } = createTestApp();
      const response = await request(testApp).get(`/status/${String(status)}`);

      expect(response.status).toBe(status);
      expect(completed()).toHaveLength(1);
      expect(completed()[0]).toMatchObject({
        statusCode: status,
        outcome,
        level,
        requestId: response.headers['x-request-id'],
      });
    },
  );

  it('correlates an invalid JSON response and does not log the body', async () => {
    const { testApp, completed, records } = createTestApp();
    const response = await request(testApp)
      .post('/private/sample')
      .set('Content-Type', 'application/json')
      .send('{"answer":"private-malformed-body"');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: { code: 'INVALID_JSON' } });
    expect(completed()[0]).toMatchObject({
      requestId: response.headers['x-request-id'],
      route: 'unresolved',
      statusCode: 400,
    });
    expect(JSON.stringify(records)).not.toContain('private-malformed-body');
  });

  it('correlates an oversized payload without logging it', async () => {
    const { testApp, completed, records } = createTestApp();
    const response = await request(testApp)
      .post('/private/sample')
      .send({ answer: 'private-oversized-answer'.repeat(100) });

    expect(response.status).toBe(413);
    expect(response.body).toMatchObject({ error: { code: 'PAYLOAD_TOO_LARGE' } });
    expect(completed()[0]).toMatchObject({
      requestId: response.headers['x-request-id'],
      route: 'unresolved',
      statusCode: 413,
    });
    expect(JSON.stringify(records)).not.toContain('private-oversized-answer');
  });

  it('correlates unexpected error logs without exposing error text or stack', async () => {
    const { testApp, completed, records } = createTestApp();
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

    try {
      const response = await request(testApp).get('/unexpected-error');

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected error occurred',
        },
      });
      expect(errorSpy).toHaveBeenCalledWith(
        {
          event: 'http_application_error',
          requestId: response.headers['x-request-id'],
          code: 'INTERNAL_SERVER_ERROR',
          statusCode: 500,
          error: { name: 'MongoServerError', code: 13 },
        },
        'Unhandled application error',
      );
      expect(completed()[0]).toMatchObject({
        requestId: response.headers['x-request-id'],
        statusCode: 500,
        outcome: 'server_error',
      });
      expect(JSON.stringify(records)).not.toContain('private-unexpected-error-message');
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('private-unexpected-error-message');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('correlates trusted application error logs and preserves the JSON response', async () => {
    const { testApp, completed } = createTestApp();
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

    try {
      const response = await request(testApp).get('/application-error');

      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Service temporarily unavailable',
        },
      });
      expect(errorSpy).toHaveBeenCalledWith(
        {
          event: 'http_application_error',
          requestId: response.headers['x-request-id'],
          code: 'SERVICE_UNAVAILABLE',
          statusCode: 503,
        },
        'Application error',
      );
      expect(completed()[0]).toMatchObject({
        requestId: response.headers['x-request-id'],
        statusCode: 503,
      });
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('records an interrupted response without forwarding the original error text', async () => {
    const { testApp, completed } = createTestApp();
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

    try {
      await expect(request(testApp).get('/interrupted')).rejects.toThrow();
      await vi.waitFor(() => {
        expect(completed()).toHaveLength(1);
      });

      expect(errorSpy).toHaveBeenCalledWith(
        {
          event: 'http_application_error',
          requestId: completed()[0]?.requestId,
          code: 'HTTP_RESPONSE_ALREADY_STARTED',
          statusCode: 200,
          error: { name: 'Error' },
        },
        'HTTP response interrupted',
      );
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('private-stream-error');
      expect(completed()[0]).toMatchObject({ outcome: 'aborted', level: 40 });
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('records a disconnected request once without reporting a successful HTTP status', async () => {
    const { testApp, completed } = createTestApp();

    await expect(request(testApp).get('/abort')).rejects.toThrow();
    await vi.waitFor(() => {
      expect(completed()).toHaveLength(1);
    });

    expect(completed()[0]).toMatchObject({
      outcome: 'aborted',
      statusCode: null,
      level: 40,
      route: '/abort',
    });
    expect(completed()[0]?.requestId).toMatch(uuidV4Pattern);
  });
});

describe('application request ID middleware ordering', () => {
  it('exposes the request ID to the configured browser origin', async () => {
    const response = await request(app).get('/health').set('Origin', env.CLIENT_ORIGIN);

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toMatch(uuidV4Pattern);
    expect(response.headers['access-control-expose-headers']).toContain('X-Request-ID');
    expect(response.headers['access-control-allow-origin']).toBe(env.CLIENT_ORIGIN);
  });

  it('adds a request ID even when CORS terminates the preflight early', async () => {
    const response = await request(app)
      .options('/api/v1/interviews')
      .set('Origin', env.CLIENT_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');

    expect(response.status).toBe(204);
    expect(response.headers['x-request-id']).toMatch(uuidV4Pattern);
    expect(response.headers['access-control-allow-origin']).toBe(env.CLIENT_ORIGIN);
  });

  it('adds a request ID to authentication errors before route handling', async () => {
    const response = await request(app).get('/api/v1/auth/me');

    expect(response.status).toBe(401);
    expect(response.headers['x-request-id']).toMatch(uuidV4Pattern);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('adds a request ID to a not-found error without changing its response', async () => {
    const response = await request(app).get('/not-a-real-route');

    expect(response.status).toBe(404);
    expect(response.headers['x-request-id']).toMatch(uuidV4Pattern);
    expect(response.body).toMatchObject({ success: false });
  });
});

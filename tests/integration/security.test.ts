import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { app } from '../../src/app.js';
import { AppError } from '../../src/shared/errors/app-error.js';
import { errorHandler } from '../../src/shared/middlewares/error-handler.middleware.js';

const testApp = express();

testApp.get('/unexpected-error', () => {
  throw new Error('sensitive-internal-error');
});

testApp.get('/application-error', () => {
  throw new AppError('SERVICE_UNAVAILABLE', 503, 'Service temporarily unavailable');
});

testApp.get('/async-error', async () => {
  await Promise.resolve();

  throw new Error('sensitive-async-error');
});

testApp.use(errorHandler);

describe('API security', () => {
  it('rejects oversized JSON request bodies', async () => {
    const response = await request(app)
      .post('/security-test')
      .send({
        data: 'a'.repeat(1024 * 1024 + 1),
      });

    expect(response.status).toBe(413);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds the allowed size',
      },
    });
  });

  it('does not expose internal error details', async () => {
    const response = await request(testApp).get('/unexpected-error');

    expect(response.status).toBe(500);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });

    expect(response.text).not.toContain('sensitive-internal-error');
    expect(response.text).not.toContain('stack');
  });

  it('preserves trusted application error responses', async () => {
    const response = await request(testApp).get('/application-error');

    expect(response.status).toBe(503);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Service temporarily unavailable',
      },
    });
  });

  it('safely handles asynchronous errors', async () => {
    const response = await request(testApp).get('/async-error');

    expect(response.status).toBe(500);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });

    expect(response.text).not.toContain('sensitive-async-error');
  });

  it('does not expose the Express framework header', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('prevents caching of authentication error responses', async () => {
    const response = await request(app).get('/api/v1/auth/me');

    expect(response.status).toBe(401);
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

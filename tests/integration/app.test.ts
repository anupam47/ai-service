import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { closeDatabase, connectDatabase } from '../../src/config/database.js';
import { markAcceptingTraffic, markNotAcceptingTraffic } from '../../src/shared/runtime-state.js';

let mongo: MongoMemoryServer | null = null;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({
    binary: { version: '7.0.14' },
  });
  await connectDatabase(mongo.getUri());
  markAcceptingTraffic();
});

afterAll(async () => {
  markNotAcceptingTraffic();
  await closeDatabase();
  await mongo?.stop();
});

describe('application foundation', () => {
  it('returns readiness 200 when MongoDB is reachable', async () => {
    markAcceptingTraffic();
    const response = await request(app).get('/ready');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      service: 'ai-service',
      status: 'ready',
      dependencies: {
        mongodb: 'connected',
      },
    });
  });

  it('keeps liveness independent from MongoDB readiness', async () => {
    markNotAcceptingTraffic();
    const health = await request(app).get('/health');
    const ready = await request(app).get('/ready');

    markAcceptingTraffic();
    expect(health.status).toBe(200);
    expect(ready.status).toBe(503);
  });

  it('returns not ready when the MongoDB connection is disconnected', async () => {
    await closeDatabase();
    markAcceptingTraffic();

    const response = await request(app).get('/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      success: false,
      service: 'ai-service',
      status: 'not_ready',
      dependencies: {
        mongodb: 'disconnected',
      },
    });

    if (!mongo) {
      throw new Error('MongoDB test server is unavailable');
    }
    await connectDatabase(mongo.getUri());
  });
  it('returns deployment metadata with no fabricated commit', async () => {
    const response = await request(app).get('/version');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      service: 'ai-service',
      version: '1.0.0',
      commit: null,
      environment: 'test',
    });
  });
  it('returns a healthy process liveness response', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      service: 'ai-service',
      status: 'healthy',
    });
    expect(response.body).toHaveProperty('uptime');
    expect(response.body).toHaveProperty('timestamp');
  });

  it('returns a structured response for unknown routes', async () => {
    const response = await request(app).get('/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });

  it('includes security headers', async () => {
    const response = await request(app).get('/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBeDefined();
    expect(response.headers['content-security-policy']).toBeDefined();
  });

  it('returns a safe client error for invalid JSON', async () => {
    const response = await request(app)
      .post('/health')
      .set('Content-Type', 'application/json')
      .send('{"invalid":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Request body contains invalid JSON',
      },
    });
  });

  it('allows the configured CORS origin', async () => {
    const response = await request(app).get('/health').set('Origin', 'http://localhost:8379');

    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:8379');
  });

  it('rejects an unconfigured CORS origin', async () => {
    const response = await request(app).get('/health').set('Origin', 'https://unapproved.example');

    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});

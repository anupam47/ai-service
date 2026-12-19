import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  checkDatabaseReadiness,
  closeDatabase,
  connectDatabase,
  getDatabaseState,
  isDatabaseReadinessProbeInFlight,
} from '../../src/config/database.js';
import { mongoHealth } from '../../src/shared/health/dependency-health.js';

let mongoServer: MongoMemoryServer;

describe('Database readiness and reconnect resilience', () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
    await connectDatabase(mongoServer.getUri());
  }, 60000);

  afterAll(async () => {
    await closeDatabase();
    await mongoServer.stop();
  });

  it('coalesces concurrent actual database readiness checks', async () => {
    const before = mongoHealth.snapshot();

    const results = await Promise.all([
      checkDatabaseReadiness(),
      checkDatabaseReadiness(),
      checkDatabaseReadiness(),
    ]);

    expect(results).toEqual([true, true, true]);
    expect(isDatabaseReadinessProbeInFlight()).toBe(false);
    const after = mongoHealth.snapshot();
    expect(after.attempts - before.attempts).toBe(1);
    expect(after.status).toBe('healthy');
  });

  it('reconnects after the driver disconnects instead of returning a settled connection promise', async () => {
    // All connections in this suite belong to MongoMemoryServer.
    await mongoose.disconnect();

    expect(getDatabaseState()).toBe('disconnected');
    expect(await checkDatabaseReadiness()).toBe(false);

    await connectDatabase(mongoServer.getUri());

    expect(getDatabaseState()).toBe('connected');
    expect(await checkDatabaseReadiness()).toBe(true);
  });
});

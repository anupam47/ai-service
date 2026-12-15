import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  checkDatabaseReadiness,
  closeDatabase,
  connectDatabase,
  getDatabaseState,
} from '../../src/config/database.js';

let mongo: MongoMemoryServer | null = null;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({
    binary: { version: '7.0.14' },
  });
});

afterAll(async () => {
  await closeDatabase();
  await mongo?.stop();
});

describe('database lifecycle', () => {
  it('connects, isolates the database name, and prevents duplicate connections', async () => {
    const uri = mongo?.getUri();
    if (!uri) {
      throw new Error('MongoDB test server is unavailable');
    }

    const [first, second] = await Promise.all([connectDatabase(uri), connectDatabase(uri)]);

    expect(first).toBe(mongoose);
    expect(second).toBe(mongoose);
    expect(getDatabaseState()).toBe('connected');
    expect(mongoose.connection.name).toBe('ai_service_db_test');
  });

  it('reports readiness and disconnects cleanly', async () => {
    expect(await checkDatabaseReadiness()).toBe(true);
    await closeDatabase();

    expect(getDatabaseState()).toBe('disconnected');
    expect(await checkDatabaseReadiness()).toBe(false);
  });

  it('reports failed connection attempts safely', async () => {
    await expect(
      connectDatabase('mongodb://127.0.0.1:1/ai_service_db?serverSelectionTimeoutMS=100'),
    ).rejects.toThrow();
  });
});

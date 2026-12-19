import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    GEMINI_RPM_LIMIT: 3,
    GEMINI_TPM_LIMIT: 1000,
    GEMINI_RPD_LIMIT: 5,
  },
}));

vi.mock('../../src/config/env.js', () => ({ env: mockEnv }));

import { GeminiQuotaModel } from '../../src/integrations/llm/providers/gemini-quota.model.js';
import {
  getGeminiQuotaSnapshot,
  reserveGeminiQuota,
} from '../../src/integrations/llm/providers/gemini-quota.service.js';

let mongoServer: MongoMemoryServer;

describe('Gemini quota monitoring', () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri(), { dbName: 'gemini_quota_metrics_test' });
    await GeminiQuotaModel.init();
  }, 60000);

  beforeEach(async () => {
    mockEnv.GEMINI_RPM_LIMIT = 3;
    mockEnv.GEMINI_TPM_LIMIT = 1000;
    mockEnv.GEMINI_RPD_LIMIT = 5;
    await GeminiQuotaModel.deleteMany({});
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2030, 0, 15, 12, 0, 10));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  it('reports empty current windows without creating any quota records', async () => {
    expect(await getGeminiQuotaSnapshot()).toEqual({
      status: 'available',
      minute: {
        startedAt: '2030-01-15T12:00:00.000Z',
        resetsAt: '2030-01-15T12:01:00.000Z',
        rpm: { used: 0, limit: 3, remaining: 3, utilizationPercent: 0 },
        estimatedTpm: { used: 0, limit: 1000, remaining: 1000, utilizationPercent: 0 },
      },
      day: {
        date: '2030-01-15',
        timezone: 'America/Los_Angeles',
        rpd: { used: 0, limit: 5, remaining: 5, utilizationPercent: 0 },
      },
    });

    expect(await GeminiQuotaModel.countDocuments()).toBe(0);
  });

  it('reads reserved RPM, estimated TPM and RPD without changing counters', async () => {
    await reserveGeminiQuota(100);
    await reserveGeminiQuota(150);

    const before = await GeminiQuotaModel.find({}).sort({ _id: 1 }).lean();

    expect(await getGeminiQuotaSnapshot()).toMatchObject({
      status: 'available',
      minute: {
        rpm: { used: 2, limit: 3, remaining: 1, utilizationPercent: 66.67 },
        estimatedTpm: { used: 250, limit: 1000, remaining: 750, utilizationPercent: 25 },
      },
      day: { rpd: { used: 2, limit: 5, remaining: 3, utilizationPercent: 40 } },
    });

    await getGeminiQuotaSnapshot();
    expect(await GeminiQuotaModel.find({}).sort({ _id: 1 }).lean()).toEqual(before);
  });

  it('reads a fresh minute window without losing the daily counter', async () => {
    await reserveGeminiQuota(200);
    vi.mocked(Date.now).mockReturnValue(Date.UTC(2030, 0, 15, 12, 1, 0));

    expect(await getGeminiQuotaSnapshot()).toMatchObject({
      status: 'available',
      minute: {
        startedAt: '2030-01-15T12:01:00.000Z',
        rpm: { used: 0 },
        estimatedTpm: { used: 0 },
      },
      day: { rpd: { used: 1 } },
    });
  });

  it('reads the new daily counter at Pacific midnight', async () => {
    vi.mocked(Date.now).mockReturnValue(Date.UTC(2030, 0, 15, 7, 59, 50));
    await reserveGeminiQuota(200);

    expect(await getGeminiQuotaSnapshot()).toMatchObject({
      day: { date: '2030-01-14', rpd: { used: 1 } },
    });

    vi.mocked(Date.now).mockReturnValue(Date.UTC(2030, 0, 15, 8, 0, 0));

    expect(await getGeminiQuotaSnapshot()).toMatchObject({
      day: { date: '2030-01-15', rpd: { used: 0 } },
    });
  });

  it('reports the real reserved counters after a daily rejection', async () => {
    mockEnv.GEMINI_RPD_LIMIT = 1;
    await reserveGeminiQuota(200);

    await expect(reserveGeminiQuota(100)).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
    });

    expect(await getGeminiQuotaSnapshot()).toMatchObject({
      minute: { rpm: { used: 2 }, estimatedTpm: { used: 300 } },
      day: { rpd: { used: 1, remaining: 0, utilizationPercent: 100 } },
    });
  });

  it('never reports negative remaining capacity when a configured limit decreases', async () => {
    await reserveGeminiQuota(500);
    mockEnv.GEMINI_TPM_LIMIT = 200;

    expect(await getGeminiQuotaSnapshot()).toMatchObject({
      minute: {
        estimatedTpm: { used: 500, limit: 200, remaining: 0, utilizationPercent: 250 },
      },
    });
  });

  it('reports unavailable instead of fabricating usage when the read fails', async () => {
    vi.spyOn(GeminiQuotaModel, 'find').mockImplementationOnce(() => {
      throw new Error('private database error');
    });

    expect(await getGeminiQuotaSnapshot()).toEqual({ status: 'unavailable' });
  });
});

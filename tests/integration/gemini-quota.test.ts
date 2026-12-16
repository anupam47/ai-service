import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    GEMINI_RPM_LIMIT: 3,
    GEMINI_TPM_LIMIT: 1000,
    GEMINI_RPD_LIMIT: 5,
  },
}));

vi.mock('../../src/config/env.js', () => ({
  env: mockEnv,
}));

import { GeminiQuotaModel } from '../../src/integrations/llm/providers/gemini-quota.model.js';

import {
  estimateInputTokens,
  reserveGeminiQuota,
} from '../../src/integrations/llm/providers/gemini-quota.service.js';

let mongoServer: MongoMemoryServer;

describe('Gemini quota service', () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();

    await mongoose.connect(mongoServer.getUri(), {
      dbName: 'gemini_quota_test',
    });

    await GeminiQuotaModel.init();
  }, 60000);

  beforeEach(async () => {
    mockEnv.GEMINI_RPM_LIMIT = 3;
    mockEnv.GEMINI_TPM_LIMIT = 1000;
    mockEnv.GEMINI_RPD_LIMIT = 5;

    await GeminiQuotaModel.deleteMany({});

    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 16, 12, 0, 10));
  });

  afterAll(async () => {
    vi.restoreAllMocks();

    await mongoose.disconnect();

    await mongoServer.stop();
  });

  it('estimates input tokens conservatively', () => {
    expect(estimateInputTokens('hello')).toBe(261);
  });

  it('includes system instruction in token estimation', () => {
    expect(estimateInputTokens('hello', 'world')).toBe(266);
  });

  it('accounts for multibyte input', () => {
    expect(estimateInputTokens('नमस्ते')).toBe(Buffer.byteLength('नमस्ते', 'utf8') + 256);
  });

  it('creates minute and daily quota records', async () => {
    await reserveGeminiQuota(100);

    const records = await GeminiQuotaModel.find({}).lean();

    expect(records).toHaveLength(2);

    for (const record of records) {
      expect(record.requests).toBe(1);
      expect(record.tokens).toBe(100);
    }
  });

  it('enforces the requests-per-minute limit', async () => {
    await reserveGeminiQuota(100);
    await reserveGeminiQuota(100);
    await reserveGeminiQuota(100);

    await expect(reserveGeminiQuota(100)).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
      statusCode: 429,
    });
  });

  it('enforces the tokens-per-minute limit', async () => {
    await reserveGeminiQuota(600);

    await expect(reserveGeminiQuota(500)).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
      statusCode: 429,
    });
  });

  it('rejects a request exceeding the entire token budget', async () => {
    await expect(reserveGeminiQuota(1001)).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
      statusCode: 429,
    });

    expect(await GeminiQuotaModel.countDocuments()).toBe(0);
  });

  it('enforces the daily request limit', async () => {
    mockEnv.GEMINI_RPM_LIMIT = 10;
    mockEnv.GEMINI_RPD_LIMIT = 2;

    await reserveGeminiQuota(100);
    await reserveGeminiQuota(100);

    await expect(reserveGeminiQuota(100)).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
      statusCode: 429,
    });
  });

  it('allows requests in a new minute window', async () => {
    mockEnv.GEMINI_RPM_LIMIT = 1;

    await reserveGeminiQuota(100);

    await expect(reserveGeminiQuota(100)).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
    });

    vi.mocked(Date.now).mockReturnValue(Date.UTC(2026, 11, 16, 12, 1, 10));

    await expect(reserveGeminiQuota(100)).resolves.toBeUndefined();
  });

  it('resets daily quota at Pacific midnight', async () => {
    mockEnv.GEMINI_RPD_LIMIT = 1;

    vi.mocked(Date.now).mockReturnValue(Date.UTC(2026, 11, 16, 7, 59, 50));

    await reserveGeminiQuota(100);

    await expect(reserveGeminiQuota(100)).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
    });

    vi.mocked(Date.now).mockReturnValue(Date.UTC(2026, 11, 16, 8, 0, 10));

    await expect(reserveGeminiQuota(100)).resolves.toBeUndefined();
  });

  it('enforces RPM under concurrent requests', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => reserveGeminiQuota(100)),
    );

    const successful = results.filter((result) => result.status === 'fulfilled');

    const rejected = results.filter((result) => result.status === 'rejected');

    expect(successful).toHaveLength(3);
    expect(rejected).toHaveLength(7);

    const minuteRecord = await GeminiQuotaModel.findOne({
      _id: /^gemini:minute:/u,
    }).lean();

    expect(minuteRecord?.requests).toBe(3);
    expect(minuteRecord?.tokens).toBe(300);
  });

  it('enforces TPM under concurrent requests', async () => {
    mockEnv.GEMINI_RPM_LIMIT = 20;
    mockEnv.GEMINI_RPD_LIMIT = 20;

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => reserveGeminiQuota(300)),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);

    const minuteRecord = await GeminiQuotaModel.findOne({
      _id: /^gemini:minute:/u,
    }).lean();

    expect(minuteRecord?.tokens).toBe(900);
  });

  it('enforces RPD under concurrent requests', async () => {
    mockEnv.GEMINI_RPM_LIMIT = 20;
    mockEnv.GEMINI_RPD_LIMIT = 2;

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => reserveGeminiQuota(50)),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(2);

    const dailyRecord = await GeminiQuotaModel.findOne({
      _id: /^gemini:day:/u,
    }).lean();

    expect(dailyRecord?.requests).toBe(2);
  });

  it.each([0, -1, 1.5, NaN, Infinity])('rejects invalid token estimate %s', async (tokens) => {
    await expect(reserveGeminiQuota(tokens)).rejects.toMatchObject({
      code: 'GEMINI_INVALID_TOKEN_ESTIMATE',
      statusCode: 400,
    });
  });

  it('fails safely when quota storage is unavailable', async () => {
    const updateSpy = vi.spyOn(GeminiQuotaModel, 'updateOne').mockImplementationOnce(() => {
      throw new Error('sensitive-database-error');
    });

    try {
      await expect(reserveGeminiQuota(100)).rejects.toMatchObject({
        code: 'GEMINI_QUOTA_SERVICE_UNAVAILABLE',
        statusCode: 503,
        message: 'AI service is temporarily unavailable',
      });
    } finally {
      updateSpy.mockRestore();
    }
  });
});

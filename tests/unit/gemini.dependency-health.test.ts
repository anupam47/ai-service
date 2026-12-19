import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  generateContent: vi.fn(),
  getClient: vi.fn(),
  reserveQuota: vi.fn(),
  estimateTokens: vi.fn(),
}));

vi.mock('../../src/integrations/llm/providers/gemini.client.js', () => ({
  getGeminiClient: mocks.getClient,
}));

vi.mock('../../src/integrations/llm/providers/gemini-quota.service.js', () => ({
  reserveGeminiQuota: mocks.reserveQuota,
  estimateInputTokens: mocks.estimateTokens,
}));

import { AppError } from '../../src/shared/errors/app-error.js';
import { geminiHealth } from '../../src/shared/health/dependency-health.js';
import { generateGeminiText } from '../../src/integrations/llm/providers/gemini.provider.js';

const options = { prompt: 'private synthetic prompt' };

describe('Gemini dependency health instrumentation', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getClient.mockReturnValue({ models: { generateContent: mocks.generateContent } });
    mocks.estimateTokens.mockReturnValue(400);
    mocks.reserveQuota.mockResolvedValue(undefined);
  });

  it('does not observe local quota rejections as upstream failures', async () => {
    const before = geminiHealth.snapshot();
    mocks.reserveQuota.mockRejectedValue(new AppError('GEMINI_LOCAL_QUOTA_EXCEEDED', 429, 'limit'));

    await expect(generateGeminiText(options)).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
    });

    expect(mocks.generateContent).not.toHaveBeenCalled();
    expect(geminiHealth.snapshot().attempts).toBe(before.attempts);
  });

  it('does not count missing client configuration as an upstream call', async () => {
    const before = geminiHealth.snapshot();
    mocks.getClient.mockImplementation(() => {
      throw new AppError('GEMINI_NOT_CONFIGURED', 503, 'unavailable');
    });

    await expect(generateGeminiText(options)).rejects.toMatchObject({
      code: 'GEMINI_NOT_CONFIGURED',
    });
    expect(mocks.generateContent).not.toHaveBeenCalled();
    expect(geminiHealth.snapshot().attempts).toBe(before.attempts);
  });

  it('reports upstream quota limits without retrying Gemini', async () => {
    mocks.generateContent.mockRejectedValue(new AppError('GEMINI_QUOTA_EXCEEDED', 429, 'limit'));

    await expect(generateGeminiText(options)).rejects.toMatchObject({
      code: 'GEMINI_QUOTA_EXCEEDED',
    });

    expect(geminiHealth.snapshot()).toMatchObject({
      status: 'degraded',
      lastObservation: { outcome: 'rate_limited' },
    });
    expect(mocks.generateContent).toHaveBeenCalledTimes(1);
  });

  it('records upstream timeouts without retaining raw errors', async () => {
    const timeout = new Error('private upstream error');
    timeout.name = 'TimeoutError';
    mocks.generateContent.mockRejectedValue(timeout);

    await expect(generateGeminiText(options)).rejects.toMatchObject({ code: 'GEMINI_TIMEOUT' });
    expect(geminiHealth.snapshot()).toMatchObject({
      status: 'unavailable',
      lastObservation: { outcome: 'timeout' },
    });
    expect(JSON.stringify(geminiHealth.snapshot())).not.toContain(timeout.message);
  });

  it('recovers naturally on the next successful actual generation', async () => {
    mocks.generateContent.mockResolvedValue({ text: 'private output' });

    await expect(generateGeminiText(options)).resolves.toMatchObject({ text: 'private output' });
    expect(geminiHealth.snapshot().status).toBe('healthy');

    const serialized = JSON.stringify(geminiHealth.snapshot());
    expect(serialized).not.toContain(options.prompt);
    expect(serialized).not.toContain('private output');
    expect(mocks.generateContent).toHaveBeenCalledTimes(1);
  });

  it('distinguishes reachability from response validation', async () => {
    mocks.generateContent.mockResolvedValue({ text: '' });

    await expect(generateGeminiText(options)).rejects.toMatchObject({
      code: 'GEMINI_EMPTY_RESPONSE',
    });

    expect(geminiHealth.snapshot()).toMatchObject({
      status: 'healthy',
      lastObservation: { outcome: 'reachable' },
    });
  });
});

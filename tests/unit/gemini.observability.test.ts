import { FinishReason } from '@google/genai';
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
import { llmMetrics, withLLMOperation } from '../../src/integrations/llm/llm.observability.js';
import {
  generateGeminiJson,
  generateGeminiText,
} from '../../src/integrations/llm/providers/gemini.provider.js';

const options = { prompt: 'private test prompt' };
const usageMetadata = { promptTokenCount: 120, candidatesTokenCount: 30, totalTokenCount: 150 };

describe('Gemini generation instrumentation', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getClient.mockReturnValue({ models: { generateContent: mocks.generateContent } });
    mocks.estimateTokens.mockReturnValue(400);
    mocks.reserveQuota.mockResolvedValue(undefined);
  });

  it('preserves successful provider output and tracks operation usage', async () => {
    const before = llmMetrics.snapshot().operations.question_generation;

    mocks.generateContent.mockResolvedValue({ text: 'answer', usageMetadata });
    const result = await withLLMOperation('question_generation', () => generateGeminiText(options));

    expect(result).toMatchObject({
      text: 'answer',
      provider: 'gemini',
      usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150 },
    });
    expect(mocks.generateContent).toHaveBeenCalledTimes(1);
    expect(mocks.reserveQuota).toHaveBeenCalledExactlyOnceWith(400);

    const after = llmMetrics.snapshot().operations.question_generation;
    expect(after.generationSucceeded - before.generationSucceeded).toBe(1);
    expect(after.providerRequests - before.providerRequests).toBe(1);
    expect(after.tokenUsage.total.tokens - before.tokenUsage.total.tokens).toBe(150);
    expect(JSON.stringify(llmMetrics.snapshot())).not.toContain(options.prompt);
  });

  it('does not contact Gemini when local quota reservation fails', async () => {
    const before = llmMetrics.snapshot().total;

    mocks.reserveQuota.mockRejectedValue(new AppError('GEMINI_LOCAL_QUOTA_EXCEEDED', 429, 'limit'));
    await expect(generateGeminiText(options)).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
      statusCode: 429,
    });

    const after = llmMetrics.snapshot().total;
    expect(mocks.generateContent).not.toHaveBeenCalled();
    expect(after.localQuotaRejections - before.localQuotaRejections).toBe(1);
    expect(after.providerRequests).toBe(before.providerRequests);
  });

  it('retains observed token usage for incomplete structured responses', async () => {
    const before = llmMetrics.snapshot().operations.report_generation;

    mocks.generateContent.mockResolvedValue({
      text: '{"incomplete":',
      candidates: [{ finishReason: FinishReason.MAX_TOKENS }],
      usageMetadata,
    });

    await expect(
      withLLMOperation('report_generation', () =>
        generateGeminiJson({ ...options, responseSchema: { type: 'object' } }),
      ),
    ).rejects.toMatchObject({ code: 'GEMINI_INCOMPLETE_RESPONSE' });

    const after = llmMetrics.snapshot().operations.report_generation;
    expect(after.generationFailed - before.generationFailed).toBe(1);
    expect(after.providerResponses - before.providerResponses).toBe(1);
    expect(after.providerFailures).toBe(before.providerFailures);
    expect(after.tokenUsage.total.tokens - before.tokenUsage.total.tokens).toBe(150);
  });

  it('tracks a provider timeout without manufacturing usage', async () => {
    const before = llmMetrics.snapshot().total;
    const timeout = new Error('private upstream message');
    timeout.name = 'TimeoutError';
    mocks.generateContent.mockRejectedValue(timeout);

    await expect(generateGeminiText(options)).rejects.toMatchObject({
      code: 'GEMINI_TIMEOUT',
      statusCode: 504,
    });

    const after = llmMetrics.snapshot().total;
    expect(after.providerTimeouts - before.providerTimeouts).toBe(1);
    expect(after.providerFailures - before.providerFailures).toBe(1);
    expect(after.tokenUsage.total).toEqual(before.tokenUsage.total);
    expect(JSON.stringify(llmMetrics.snapshot())).not.toContain(timeout.message);
  });

  it('records missing provider usage without changing the response contract', async () => {
    const before = llmMetrics.snapshot().total;
    mocks.generateContent.mockResolvedValue({ text: 'answer' });

    const result = await generateGeminiText(options);

    expect(result.usage).toEqual({ inputTokens: null, outputTokens: null, totalTokens: null });
    const after = llmMetrics.snapshot().total;
    expect(
      after.tokenUsage.responsesWithIncompleteUsage -
        before.tokenUsage.responsesWithIncompleteUsage,
    ).toBe(1);
  });
});

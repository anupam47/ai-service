import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const mocks = vi.hoisted(() => ({
  generateJson: vi.fn(),
  generateText: vi.fn(),
}));

vi.mock('../../src/integrations/llm/llm.registry.js', () => ({
  getLLMProvider: () => ({
    name: 'gemini',
    generateJson: mocks.generateJson,
    generateText: mocks.generateText,
  }),
}));

import { llmMetrics, withLLMOperation } from '../../src/integrations/llm/llm.observability.js';
import { generateLLMStructured } from '../../src/integrations/llm/llm.service.js';
import type { LLMGenerationResult } from '../../src/integrations/llm/llm.types.js';

const options = { prompt: 'Generate an object', schema: z.object({ value: z.string() }) };

function providerResult(text: string): LLMGenerationResult {
  return {
    text,
    provider: 'gemini',
    model: 'test-model',
    usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
  };
}

describe('Structured LLM validation instrumentation', () => {
  it('counts successful parsing in the active operation', async () => {
    const before = llmMetrics.snapshot().operations.report_generation;
    mocks.generateJson.mockResolvedValueOnce(providerResult('{"value":"ok"}'));

    const result = await withLLMOperation('report_generation', () =>
      generateLLMStructured(options),
    );

    expect(result.data).toEqual({ value: 'ok' });
    const after = llmMetrics.snapshot().operations.report_generation;
    expect(after.structuredValidationSucceeded - before.structuredValidationSucceeded).toBe(1);
    expect(after.structuredValidationFailed).toBe(before.structuredValidationFailed);
  });

  it('counts invalid JSON without swallowing the original error', async () => {
    const before = llmMetrics.snapshot().operations.answer_evaluation;
    mocks.generateJson.mockResolvedValueOnce(providerResult('not valid JSON'));

    await expect(
      withLLMOperation('answer_evaluation', () => generateLLMStructured(options)),
    ).rejects.toThrow();

    const after = llmMetrics.snapshot().operations.answer_evaluation;
    expect(after.structuredValidationFailed - before.structuredValidationFailed).toBe(1);
    expect(after.structuredValidationSucceeded).toBe(before.structuredValidationSucceeded);
  });

  it('does not count an upstream rejection as a structured parsing failure', async () => {
    const before = llmMetrics.snapshot().total;
    const error = new Error('provider failure');
    mocks.generateJson.mockRejectedValueOnce(error);

    await expect(generateLLMStructured(options)).rejects.toBe(error);

    const after = llmMetrics.snapshot().total;
    expect(after.structuredValidationSucceeded).toBe(before.structuredValidationSucceeded);
    expect(after.structuredValidationFailed).toBe(before.structuredValidationFailed);
  });
});

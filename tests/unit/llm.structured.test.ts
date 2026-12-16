import { beforeEach, describe, expect, it, vi } from 'vitest';

import { z } from 'zod';

import { AppError } from '../../src/shared/errors/app-error.js';

import { generateLLMStructured } from '../../src/integrations/llm/llm.service.js';

import { LLM_INPUT_LIMITS } from '../../src/integrations/llm/llm.constants.js';

const { mockGetLLMProvider, mockGenerateJson } = vi.hoisted(() => ({
  mockGetLLMProvider: vi.fn(),
  mockGenerateJson: vi.fn(),
}));

vi.mock('../../src/integrations/llm/llm.registry.js', () => ({
  getLLMProvider: mockGetLLMProvider,
}));

const responseSchema = z.strictObject({
  question: z.string().trim().min(1),
  score: z.number().int().min(0).max(10),
});

const providerResponse = {
  text: JSON.stringify({
    question: 'Explain React hooks.',
    score: 8,
  }),
  provider: 'gemini',
  model: 'gemini-3.5-flash-lite',
  usage: {
    inputTokens: 20,
    outputTokens: 10,
    totalTokens: 30,
  },
};

describe('generateLLMStructured', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mockGetLLMProvider.mockReturnValue({
      name: 'gemini',
      generateJson: mockGenerateJson,
    });

    mockGenerateJson.mockResolvedValue(providerResponse);
  });

  it('returns validated data and generation metadata', async () => {
    const result = await generateLLMStructured({
      prompt: 'Generate an interview question.',
      schema: responseSchema,
    });

    expect(result).toEqual({
      data: {
        question: 'Explain React hooks.',
        score: 8,
      },
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      usage: {
        inputTokens: 20,
        outputTokens: 10,
        totalTokens: 30,
      },
    });
  });

  it('selects the configured provider exactly once', async () => {
    await generateLLMStructured({
      prompt: 'Generate a question.',
      schema: responseSchema,
    });

    expect(mockGetLLMProvider).toHaveBeenCalledTimes(1);
    expect(mockGenerateJson).toHaveBeenCalledTimes(1);
  });

  it('passes converted JSON Schema to the provider', async () => {
    await generateLLMStructured({
      prompt: 'Generate a question.',
      schema: responseSchema,
    });

    expect(mockGenerateJson).toHaveBeenCalledWith({
      prompt: 'Generate a question.',
      responseSchema: expect.objectContaining({
        type: 'object',
        properties: {
          question: expect.objectContaining({
            type: 'string',
          }) as unknown,
          score: expect.objectContaining({
            type: 'integer',
            minimum: 0,
            maximum: 10,
          }) as unknown,
        },
        additionalProperties: false,
      }) as unknown,
    });
  });

  it('trims the generation prompt', async () => {
    await generateLLMStructured({
      prompt: '  Generate a question.  ',
      schema: responseSchema,
    });

    expect(mockGenerateJson).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: 'Generate a question.',
      }),
    );
  });

  it('preserves the system instruction', async () => {
    await generateLLMStructured({
      prompt: 'Generate a question.',
      systemInstruction: 'You are a technical interviewer.',
      schema: responseSchema,
    });

    expect(mockGenerateJson).toHaveBeenCalledWith(
      expect.objectContaining({
        systemInstruction: 'You are a technical interviewer.',
      }),
    );
  });

  it.each(['', '   ', '\n\t'])('rejects empty prompt: %j', async (prompt) => {
    await expect(
      generateLLMStructured({
        prompt,
        schema: responseSchema,
      }),
    ).rejects.toMatchObject({
      code: 'LLM_EMPTY_PROMPT',
      statusCode: 400,
    });

    expect(mockGetLLMProvider).not.toHaveBeenCalled();
    expect(mockGenerateJson).not.toHaveBeenCalled();
  });

  it('rejects oversized prompts before provider selection', async () => {
    await expect(
      generateLLMStructured({
        prompt: 'a'.repeat(LLM_INPUT_LIMITS.MAX_PROMPT_LENGTH + 1),
        schema: responseSchema,
      }),
    ).rejects.toMatchObject({
      code: 'LLM_PROMPT_TOO_LARGE',
      statusCode: 400,
    });

    expect(mockGetLLMProvider).not.toHaveBeenCalled();
    expect(mockGenerateJson).not.toHaveBeenCalled();
  });

  it('accepts a prompt at the maximum allowed length', async () => {
    await generateLLMStructured({
      prompt: 'a'.repeat(LLM_INPUT_LIMITS.MAX_PROMPT_LENGTH),
      schema: responseSchema,
    });

    expect(mockGenerateJson).toHaveBeenCalledTimes(1);
  });

  it('rejects oversized system instructions', async () => {
    await expect(
      generateLLMStructured({
        prompt: 'Generate a question.',
        systemInstruction: 'a'.repeat(LLM_INPUT_LIMITS.MAX_SYSTEM_INSTRUCTION_LENGTH + 1),
        schema: responseSchema,
      }),
    ).rejects.toMatchObject({
      code: 'LLM_SYSTEM_INSTRUCTION_TOO_LARGE',
      statusCode: 400,
    });

    expect(mockGetLLMProvider).not.toHaveBeenCalled();
    expect(mockGenerateJson).not.toHaveBeenCalled();
  });

  it('accepts a system instruction at the maximum allowed length', async () => {
    await generateLLMStructured({
      prompt: 'Generate a question.',
      systemInstruction: 'a'.repeat(LLM_INPUT_LIMITS.MAX_SYSTEM_INSTRUCTION_LENGTH),
      schema: responseSchema,
    });

    expect(mockGenerateJson).toHaveBeenCalledTimes(1);
  });

  it('rejects unsupported schemas before provider selection', async () => {
    await expect(
      generateLLMStructured({
        prompt: 'Generate a response.',
        schema: z.date(),
      }),
    ).rejects.toMatchObject({
      code: 'LLM_SCHEMA_CONVERSION_FAILED',
      statusCode: 500,
    });

    expect(mockGetLLMProvider).not.toHaveBeenCalled();
    expect(mockGenerateJson).not.toHaveBeenCalled();
  });

  it('rejects malformed provider JSON without retrying', async () => {
    mockGenerateJson.mockResolvedValue({
      ...providerResponse,
      text: 'invalid JSON',
    });

    await expect(
      generateLLMStructured({
        prompt: 'Generate a question.',
        schema: responseSchema,
      }),
    ).rejects.toMatchObject({
      code: 'LLM_INVALID_JSON_RESPONSE',
      statusCode: 502,
    });

    expect(mockGenerateJson).toHaveBeenCalledTimes(1);
  });

  it('rejects schema-invalid provider responses without retrying', async () => {
    mockGenerateJson.mockResolvedValue({
      ...providerResponse,
      text: JSON.stringify({
        question: 'Explain React hooks.',
        score: 100,
      }),
    });

    await expect(
      generateLLMStructured({
        prompt: 'Generate a question.',
        schema: responseSchema,
      }),
    ).rejects.toMatchObject({
      code: 'LLM_RESPONSE_VALIDATION_FAILED',
      statusCode: 502,
    });

    expect(mockGenerateJson).toHaveBeenCalledTimes(1);
  });

  it('preserves provider errors without retrying', async () => {
    const error = new AppError('GEMINI_QUOTA_EXCEEDED', 429, 'AI usage limit reached');

    mockGenerateJson.mockRejectedValue(error);

    await expect(
      generateLLMStructured({
        prompt: 'Generate a question.',
        schema: responseSchema,
      }),
    ).rejects.toBe(error);

    expect(mockGenerateJson).toHaveBeenCalledTimes(1);
  });

  it('propagates provider registry failures', async () => {
    const error = new Error('Provider registry unavailable');

    mockGetLLMProvider.mockImplementation(() => {
      throw error;
    });

    await expect(
      generateLLMStructured({
        prompt: 'Generate a question.',
        schema: responseSchema,
      }),
    ).rejects.toBe(error);

    expect(mockGenerateJson).not.toHaveBeenCalled();
  });

  it('returns normalized schema output', async () => {
    mockGenerateJson.mockResolvedValue({
      ...providerResponse,
      text: JSON.stringify({
        question: '  Explain React hooks.  ',
        score: 8,
      }),
    });

    const result = await generateLLMStructured({
      prompt: 'Generate a question.',
      schema: responseSchema,
    });

    expect(result.data.question).toBe('Explain React hooks.');
  });

  it('preserves unavailable token usage metadata', async () => {
    mockGenerateJson.mockResolvedValue({
      ...providerResponse,
      usage: {
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
      },
    });

    const result = await generateLLMStructured({
      prompt: 'Generate a question.',
      schema: responseSchema,
    });

    expect(result.usage).toEqual({
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
    });
  });
});

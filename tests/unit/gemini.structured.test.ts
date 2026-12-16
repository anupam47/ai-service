import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FinishReason } from '@google/genai';

import { AppError } from '../../src/shared/errors/app-error.js';

import { generateGeminiJson } from '../../src/integrations/llm/providers/gemini.provider.js';

const {
  mockGenerateContent,
  mockGetGeminiClient,
  mockEstimateInputTokens,
  mockReserveGeminiQuota,
} = vi.hoisted(() => ({
  mockGenerateContent: vi.fn(),
  mockGetGeminiClient: vi.fn(),
  mockEstimateInputTokens: vi.fn(),
  mockReserveGeminiQuota: vi.fn(),
}));

vi.mock('../../src/config/env.js', () => ({
  env: {
    GEMINI_MODEL: 'gemini-3.5-flash-lite',
    GEMINI_TIMEOUT_MS: 30000,
    GEMINI_MAX_OUTPUT_TOKENS: 2048,
  },
}));

vi.mock('../../src/integrations/llm/providers/gemini.client.js', () => ({
  getGeminiClient: mockGetGeminiClient,
}));

vi.mock('../../src/integrations/llm/providers/gemini-quota.service.js', () => ({
  estimateInputTokens: mockEstimateInputTokens,
  reserveGeminiQuota: mockReserveGeminiQuota,
}));

vi.mock('../../src/shared/logger/logger.js', () => ({
  logger: {
    warn: vi.fn(),
  },
}));

const responseSchema = {
  type: 'object',
  properties: {
    question: {
      type: 'string',
    },
  },
  required: ['question'],
  additionalProperties: false,
};

const generationOptions = {
  prompt: 'Generate a React interview question.',
  systemInstruction: 'You are a technical interviewer.',
  responseSchema,
};

const successfulResponse = {
  text: '{"question":"Explain React hooks."}',
  candidates: [
    {
      finishReason: FinishReason.STOP,
    },
  ],
  usageMetadata: {
    promptTokenCount: 30,
    candidatesTokenCount: 15,
    totalTokenCount: 45,
  },
};

describe('generateGeminiJson', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mockGetGeminiClient.mockReturnValue({
      models: {
        generateContent: mockGenerateContent,
      },
    });

    mockEstimateInputTokens.mockReturnValue(500);

    mockReserveGeminiQuota.mockResolvedValue(undefined);

    mockGenerateContent.mockResolvedValue(successfulResponse);
  });

  it('returns structured generation response and metadata', async () => {
    const result = await generateGeminiJson(generationOptions);

    expect(result).toEqual({
      text: '{"question":"Explain React hooks."}',
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      usage: {
        inputTokens: 30,
        outputTokens: 15,
        totalTokens: 45,
      },
    });
  });

  it('configures native Gemini JSON generation', async () => {
    await generateGeminiJson(generationOptions);

    expect(mockGenerateContent).toHaveBeenCalledWith({
      model: 'gemini-3.5-flash-lite',
      contents: generationOptions.prompt,
      config: {
        abortSignal: expect.any(AbortSignal) as unknown,
        maxOutputTokens: 2048,
        temperature: 0.3,
        systemInstruction: generationOptions.systemInstruction,
        responseMimeType: 'application/json',
        responseJsonSchema: responseSchema,
      },
    });
  });

  it('includes JSON Schema in quota token estimation', async () => {
    await generateGeminiJson(generationOptions);

    expect(mockEstimateInputTokens).toHaveBeenCalledWith(
      `${generationOptions.prompt}\n${JSON.stringify(responseSchema)}`,
      generationOptions.systemInstruction,
    );

    expect(mockReserveGeminiQuota).toHaveBeenCalledWith(500);
  });

  it('reserves quota before calling Gemini', async () => {
    await generateGeminiJson(generationOptions);

    expect(mockReserveGeminiQuota).toHaveBeenCalledBefore(mockGenerateContent);
  });

  it('rejects blank prompts without reserving quota', async () => {
    await expect(
      generateGeminiJson({
        ...generationOptions,
        prompt: '   ',
      }),
    ).rejects.toMatchObject({
      code: 'GEMINI_EMPTY_PROMPT',
      statusCode: 400,
    });

    expect(mockGetGeminiClient).not.toHaveBeenCalled();
    expect(mockReserveGeminiQuota).not.toHaveBeenCalled();
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it('trims the generation prompt', async () => {
    await generateGeminiJson({
      ...generationOptions,
      prompt: '  Generate a question.  ',
    });

    expect(mockGenerateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        contents: 'Generate a question.',
      }),
    );
  });

  it.each([
    FinishReason.MAX_TOKENS,
    FinishReason.SAFETY,
    FinishReason.RECITATION,
    FinishReason.OTHER,
    FinishReason.FINISH_REASON_UNSPECIFIED,
  ])('rejects incomplete response with finish reason %s', async (finishReason) => {
    mockGenerateContent.mockResolvedValue({
      ...successfulResponse,
      candidates: [
        {
          finishReason,
        },
      ],
    });

    await expect(generateGeminiJson(generationOptions)).rejects.toMatchObject({
      code: 'GEMINI_INCOMPLETE_RESPONSE',
      statusCode: 502,
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, [], [{}]])('rejects missing completion metadata: %j', async (candidates) => {
    mockGenerateContent.mockResolvedValue({
      ...successfulResponse,
      candidates,
    });

    await expect(generateGeminiJson(generationOptions)).rejects.toMatchObject({
      code: 'GEMINI_INCOMPLETE_RESPONSE',
      statusCode: 502,
    });
  });

  it.each(['', '   ', undefined])('rejects empty completed response: %j', async (text) => {
    mockGenerateContent.mockResolvedValue({
      ...successfulResponse,
      text,
    });

    await expect(generateGeminiJson(generationOptions)).rejects.toMatchObject({
      code: 'GEMINI_EMPTY_RESPONSE',
      statusCode: 502,
    });
  });

  it('trims the generated JSON response', async () => {
    mockGenerateContent.mockResolvedValue({
      ...successfulResponse,
      text: '  {"question":"Explain React hooks."}  ',
    });

    const result = await generateGeminiJson(generationOptions);

    expect(result.text).toBe('{"question":"Explain React hooks."}');
  });

  it('preserves unavailable token usage metadata', async () => {
    mockGenerateContent.mockResolvedValue({
      ...successfulResponse,
      usageMetadata: undefined,
    });

    const result = await generateGeminiJson(generationOptions);

    expect(result.usage).toEqual({
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
    });
  });

  it('does not call Gemini when quota reservation fails', async () => {
    const error = new AppError('GEMINI_LOCAL_QUOTA_EXCEEDED', 429, 'AI usage limit reached');

    mockReserveGeminiQuota.mockRejectedValue(error);

    await expect(generateGeminiJson(generationOptions)).rejects.toBe(error);

    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it('maps generation timeouts without retrying', async () => {
    const error = new Error('Request timed out');

    error.name = 'TimeoutError';

    mockGenerateContent.mockRejectedValue(error);

    await expect(generateGeminiJson(generationOptions)).rejects.toMatchObject({
      code: 'GEMINI_TIMEOUT',
      statusCode: 504,
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  it('leaves JSON parsing to the centralized LLM service', async () => {
    mockGenerateContent.mockResolvedValue({
      ...successfulResponse,
      text: 'invalid JSON',
    });

    const result = await generateGeminiJson(generationOptions);

    expect(result.text).toBe('invalid JSON');
  });
});

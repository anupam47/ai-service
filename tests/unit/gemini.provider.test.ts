import { ApiError } from '@google/genai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError } from '../../src/shared/errors/app-error.js';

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

import { generateGeminiText } from '../../src/integrations/llm/providers/gemini.provider.js';

describe('Gemini generation provider', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mockGetGeminiClient.mockReturnValue({
      models: {
        generateContent: mockGenerateContent,
      },
    });

    mockEstimateInputTokens.mockReturnValue(300);
    mockReserveGeminiQuota.mockResolvedValue(undefined);

    mockGenerateContent.mockResolvedValue({
      text: '  Explain React hooks.  ',
      usageMetadata: {
        promptTokenCount: 20,
        candidatesTokenCount: 10,
        totalTokenCount: 30,
      },
    });
  });

  it('generates text and returns token usage metadata', async () => {
    const result = await generateGeminiText({
      prompt: 'Generate an interview question',
    });

    expect(result).toEqual({
      text: 'Explain React hooks.',
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      usage: {
        inputTokens: 20,
        outputTokens: 10,
        totalTokens: 30,
      },
    });
  });

  it('rejects empty prompts before initializing the client', async () => {
    await expect(generateGeminiText({ prompt: '   ' })).rejects.toMatchObject({
      code: 'GEMINI_EMPTY_PROMPT',
      statusCode: 400,
    });

    expect(mockGetGeminiClient).not.toHaveBeenCalled();
    expect(mockReserveGeminiQuota).not.toHaveBeenCalled();
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it('passes configured generation options to the SDK', async () => {
    await generateGeminiText({
      prompt: '  Generate a question  ',
      systemInstruction: 'Act as a technical interviewer',
    });

    expect(mockGenerateContent).toHaveBeenCalledExactlyOnceWith({
      model: 'gemini-3.5-flash-lite',
      contents: 'Generate a question',
      config: {
        abortSignal: expect.any(AbortSignal) as unknown,
        maxOutputTokens: 2048,
        temperature: 0.3,
        systemInstruction: 'Act as a technical interviewer',
      },
    });
  });

  it('estimates tokens using prompt and system instruction', async () => {
    await generateGeminiText({
      prompt: '  Explain closures  ',
      systemInstruction: 'Act as an interviewer',
    });

    expect(mockEstimateInputTokens).toHaveBeenCalledExactlyOnceWith(
      'Explain closures',
      'Act as an interviewer',
    );

    expect(mockReserveGeminiQuota).toHaveBeenCalledExactlyOnceWith(300);
  });

  it('reserves quota before calling the Gemini API', async () => {
    await generateGeminiText({
      prompt: 'Generate a question',
    });

    expect(mockReserveGeminiQuota).toHaveBeenCalledBefore(mockGenerateContent);
  });

  it('does not call Gemini when local quota is exceeded', async () => {
    mockReserveGeminiQuota.mockRejectedValue(
      new AppError('GEMINI_LOCAL_QUOTA_EXCEEDED', 429, 'AI usage limit reached'),
    );

    await expect(generateGeminiText({ prompt: 'Generate a question' })).rejects.toMatchObject({
      code: 'GEMINI_LOCAL_QUOTA_EXCEEDED',
      statusCode: 429,
    });

    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it('does not call Gemini when quota storage is unavailable', async () => {
    mockReserveGeminiQuota.mockRejectedValue(
      new AppError(
        'GEMINI_QUOTA_SERVICE_UNAVAILABLE',
        503,
        'AI service is temporarily unavailable',
      ),
    );

    await expect(generateGeminiText({ prompt: 'Generate a question' })).rejects.toMatchObject({
      code: 'GEMINI_QUOTA_SERVICE_UNAVAILABLE',
      statusCode: 503,
    });

    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it('rejects empty provider responses', async () => {
    mockGenerateContent.mockResolvedValue({
      text: '   ',
    });

    await expect(generateGeminiText({ prompt: 'Generate a question' })).rejects.toMatchObject({
      code: 'GEMINI_EMPTY_RESPONSE',
      statusCode: 502,
    });
  });

  it('returns null when token usage metadata is missing', async () => {
    mockGenerateContent.mockResolvedValue({
      text: 'Explain JavaScript promises.',
    });

    const result = await generateGeminiText({
      prompt: 'Generate a question',
    });

    expect(result.usage).toEqual({
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
    });
  });

  it('maps provider quota errors without retrying generation', async () => {
    mockGenerateContent.mockRejectedValue(
      new ApiError({
        status: 429,
        message: 'sensitive-provider-error',
      }),
    );

    await expect(generateGeminiText({ prompt: 'Generate a question' })).rejects.toMatchObject({
      code: 'GEMINI_QUOTA_EXCEEDED',
      statusCode: 429,
      message: 'AI usage limit reached. Please try again later.',
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  it('maps provider timeout errors', async () => {
    const error = new Error('Request timed out');

    error.name = 'TimeoutError';

    mockGenerateContent.mockRejectedValue(error);

    await expect(generateGeminiText({ prompt: 'Generate a question' })).rejects.toMatchObject({
      code: 'GEMINI_TIMEOUT',
      statusCode: 504,
    });
  });

  it('does not reserve quota when the API key is missing', async () => {
    mockGetGeminiClient.mockImplementation(() => {
      throw new AppError('GEMINI_NOT_CONFIGURED', 503, 'AI service is temporarily unavailable');
    });

    await expect(generateGeminiText({ prompt: 'Generate a question' })).rejects.toMatchObject({
      code: 'GEMINI_NOT_CONFIGURED',
      statusCode: 503,
    });

    expect(mockReserveGeminiQuota).not.toHaveBeenCalled();
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });
});

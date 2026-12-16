import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError } from '../../src/shared/errors/app-error.js';

import type { LLMGenerationResult } from '../../src/integrations/llm/llm.types.js';

const { mockGetLLMProvider, mockGenerateText } = vi.hoisted(() => ({
  mockGetLLMProvider: vi.fn(),
  mockGenerateText: vi.fn(),
}));

vi.mock('../../src/integrations/llm/llm.registry.js', () => ({
  getLLMProvider: mockGetLLMProvider,
}));

import { generateLLMText } from '../../src/integrations/llm/llm.service.js';

const mockResult: LLMGenerationResult = {
  text: 'Explain React hooks.',
  provider: 'gemini',
  model: 'gemini-3.5-flash-lite',
  usage: {
    inputTokens: 20,
    outputTokens: 10,
    totalTokens: 30,
  },
};

describe('Centralized LLM service', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mockGetLLMProvider.mockReturnValue({
      name: 'gemini',
      generateText: mockGenerateText,
    });

    mockGenerateText.mockResolvedValue(mockResult);
  });

  it('generates text through the configured provider', async () => {
    const result = await generateLLMText({
      prompt: 'Generate an interview question',
    });

    expect(result).toEqual(mockResult);
  });

  it('selects the configured provider exactly once', async () => {
    await generateLLMText({
      prompt: 'Generate a question',
    });

    expect(mockGetLLMProvider).toHaveBeenCalledExactlyOnceWith();
  });

  it('trims the prompt before forwarding it', async () => {
    await generateLLMText({
      prompt: '  Explain React hooks  ',
    });

    expect(mockGenerateText).toHaveBeenCalledExactlyOnceWith({
      prompt: 'Explain React hooks',
    });
  });

  it('preserves the system instruction', async () => {
    await generateLLMText({
      prompt: 'Generate a question',
      systemInstruction: 'Act as a technical interviewer',
    });

    expect(mockGenerateText).toHaveBeenCalledExactlyOnceWith({
      prompt: 'Generate a question',
      systemInstruction: 'Act as a technical interviewer',
    });
  });

  it.each(['', '   ', '\n\t'])(
    'rejects blank prompt %j before selecting a provider',
    async (prompt) => {
      await expect(generateLLMText({ prompt })).rejects.toMatchObject({
        code: 'LLM_EMPTY_PROMPT',
        statusCode: 400,
      });

      expect(mockGetLLMProvider).not.toHaveBeenCalled();
      expect(mockGenerateText).not.toHaveBeenCalled();
    },
  );

  it('preserves provider errors without retrying', async () => {
    const error = new AppError('GEMINI_LOCAL_QUOTA_EXCEEDED', 429, 'AI usage limit reached');

    mockGenerateText.mockRejectedValue(error);

    await expect(generateLLMText({ prompt: 'Generate a question' })).rejects.toBe(error);

    expect(mockGenerateText).toHaveBeenCalledTimes(1);
  });

  it('does not generate text when provider selection fails', async () => {
    const error = new AppError(
      'LLM_PROVIDER_UNAVAILABLE',
      503,
      'AI service is temporarily unavailable',
    );

    mockGetLLMProvider.mockImplementation(() => {
      throw error;
    });

    await expect(generateLLMText({ prompt: 'Generate a question' })).rejects.toBe(error);

    expect(mockGenerateText).not.toHaveBeenCalled();
  });

  it('returns the original provider response without modification', async () => {
    const result = await generateLLMText({
      prompt: 'Generate a question',
    });

    expect(result).toBe(mockResult);
  });
});

import { env } from '../../../config/env.js';
import { AppError } from '../../../shared/errors/app-error.js';

import { getGeminiClient } from './gemini.client.js';
import { mapGeminiError } from './gemini.errors.js';
import { estimateInputTokens, reserveGeminiQuota } from './gemini-quota.service.js';

export interface GeminiGenerationOptions {
  prompt: string;
  systemInstruction?: string;
}

export interface GeminiGenerationResult {
  text: string;
  model: string;
  usage: {
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
  };
}

export async function generateGeminiText(
  options: GeminiGenerationOptions,
): Promise<GeminiGenerationResult> {
  const prompt = options.prompt.trim();

  if (!prompt) {
    throw new AppError('GEMINI_EMPTY_PROMPT', 400, 'AI generation prompt is required');
  }

  try {
    const client = getGeminiClient();

    const estimatedTokens = estimateInputTokens(prompt, options.systemInstruction);

    await reserveGeminiQuota(estimatedTokens);

    const abortSignal = AbortSignal.timeout(env.GEMINI_TIMEOUT_MS);

    const response = await client.models.generateContent({
      model: env.GEMINI_MODEL,
      contents: prompt,
      config: {
        abortSignal,
        maxOutputTokens: env.GEMINI_MAX_OUTPUT_TOKENS,
        temperature: 0.3,
        ...(options.systemInstruction
          ? {
              systemInstruction: options.systemInstruction,
            }
          : {}),
      },
    });

    const text = response.text?.trim();

    if (!text) {
      throw new AppError('GEMINI_EMPTY_RESPONSE', 502, 'AI provider returned an empty response');
    }

    return {
      text,
      model: env.GEMINI_MODEL,
      usage: {
        inputTokens: response.usageMetadata?.promptTokenCount ?? null,
        outputTokens: response.usageMetadata?.candidatesTokenCount ?? null,
        totalTokens: response.usageMetadata?.totalTokenCount ?? null,
      },
    };
  } catch (error) {
    throw mapGeminiError(error);
  }
}

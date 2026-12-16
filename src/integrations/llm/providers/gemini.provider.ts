import { ApiError, FinishReason } from '@google/genai';

import { env } from '../../../config/env.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { logger } from '../../../shared/logger/logger.js';

import type { LLMProvider } from '../llm.interface.js';

import type {
  LLMGenerationOptions,
  LLMGenerationResult,
  LLMJsonGenerationOptions,
} from '../llm.types.js';

import { getGeminiClient } from './gemini.client.js';
import { mapGeminiError } from './gemini.errors.js';

import { estimateInputTokens, reserveGeminiQuota } from './gemini-quota.service.js';

async function generateGeminiContent(
  options: LLMGenerationOptions,
  responseSchema?: Record<string, unknown>,
): Promise<LLMGenerationResult> {
  const prompt = options.prompt.trim();

  if (!prompt) {
    throw new AppError('GEMINI_EMPTY_PROMPT', 400, 'AI generation prompt is required');
  }

  const startedAt = Date.now();

  let stage:
    'client_initialization' | 'quota_reservation' | 'provider_request' | 'response_validation' =
    'client_initialization';

  try {
    const client = getGeminiClient();

    stage = 'quota_reservation';

    const quotaPrompt = responseSchema ? `${prompt}\n${JSON.stringify(responseSchema)}` : prompt;

    const estimatedTokens = estimateInputTokens(quotaPrompt, options.systemInstruction);

    await reserveGeminiQuota(estimatedTokens);

    stage = 'provider_request';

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

        ...(responseSchema
          ? {
              responseMimeType: 'application/json',
              responseJsonSchema: responseSchema,
            }
          : {}),
      },
    });

    stage = 'response_validation';

    if (responseSchema) {
      const finishReason = response.candidates?.[0]?.finishReason;

      if (finishReason !== FinishReason.STOP) {
        throw new AppError(
          'GEMINI_INCOMPLETE_RESPONSE',
          502,
          'AI provider did not complete the response',
        );
      }
    }

    const text = response.text?.trim();

    if (!text) {
      throw new AppError('GEMINI_EMPTY_RESPONSE', 502, 'AI provider returned an empty response');
    }

    return {
      text,
      provider: 'gemini',
      model: env.GEMINI_MODEL,
      usage: {
        inputTokens: response.usageMetadata?.promptTokenCount ?? null,
        outputTokens: response.usageMetadata?.candidatesTokenCount ?? null,
        totalTokens: response.usageMetadata?.totalTokenCount ?? null,
      },
    };
  } catch (error) {
    const mappedError = mapGeminiError(error);

    const upstreamStatus = error instanceof ApiError ? error.status : null;

    const errorCategory =
      error instanceof ApiError
        ? 'provider_api_error'
        : error instanceof AppError
          ? 'application_error'
          : error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
            ? 'timeout_error'
            : 'unexpected_error';

    logger.warn(
      {
        provider: 'gemini',
        model: env.GEMINI_MODEL,
        generationMode: responseSchema ? 'structured' : 'text',
        stage,
        errorCategory,
        upstreamStatus,
        applicationErrorCode: mappedError.code,
        applicationStatusCode: mappedError.statusCode,
        durationMs: Date.now() - startedAt,
      },
      'Gemini generation failed',
    );

    throw mappedError;
  }
}

export function generateGeminiText(options: LLMGenerationOptions): Promise<LLMGenerationResult> {
  return generateGeminiContent(options);
}

export function generateGeminiJson(
  options: LLMJsonGenerationOptions,
): Promise<LLMGenerationResult> {
  return generateGeminiContent(options, options.responseSchema);
}

export const geminiProvider: LLMProvider = {
  name: 'gemini',
  generateText: generateGeminiText,
  generateJson: generateGeminiJson,
};

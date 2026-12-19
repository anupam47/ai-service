import { ApiError, FinishReason } from '@google/genai';

import { env } from '../../../config/env.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { logger } from '../../../shared/logger/logger.js';
import { geminiHealth } from '../../../shared/health/dependency-health.js';
import type { DependencyObserver } from '../../../shared/health/dependency-health.js';

import type { LLMProvider } from '../llm.interface.js';
import type { LLMGenerationStage } from '../llm.observability.js';
import { getLLMOperation, llmMetrics } from '../llm.observability.js';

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

  const tracker = llmMetrics.beginGeneration(
    getLLMOperation(),
    responseSchema ? 'structured' : 'text',
  );

  let stage: LLMGenerationStage = 'client_initialization';
  let observeProvider: DependencyObserver | undefined;

  try {
    const client = getGeminiClient();

    stage = 'quota_reservation';

    const quotaPrompt = responseSchema ? `${prompt}\n${JSON.stringify(responseSchema)}` : prompt;

    const estimatedTokens = estimateInputTokens(quotaPrompt, options.systemInstruction);

    await reserveGeminiQuota(estimatedTokens);
    tracker.quotaReserved(estimatedTokens);

    stage = 'provider_request';

    const abortSignal = AbortSignal.timeout(env.GEMINI_TIMEOUT_MS);

    tracker.providerStarted();
    observeProvider = geminiHealth.begin();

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

    observeProvider('reachable');
    stage = 'response_validation';

    const usage = {
      inputTokens: response.usageMetadata?.promptTokenCount ?? null,
      outputTokens: response.usageMetadata?.candidatesTokenCount ?? null,
      totalTokens: response.usageMetadata?.totalTokenCount ?? null,
    };

    tracker.providerResponded(usage);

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

    tracker.succeed();

    return {
      text,
      provider: 'gemini',
      model: env.GEMINI_MODEL,
      usage,
    };
  } catch (error) {
    const mappedError = mapGeminiError(error);

    tracker.fail(stage, mappedError.code);

    if (stage === 'provider_request' && observeProvider) {
      if (mappedError.code === 'GEMINI_QUOTA_EXCEEDED') {
        observeProvider('rate_limited');
      } else if (mappedError.code === 'GEMINI_TIMEOUT') {
        observeProvider('timeout');
      } else {
        observeProvider('unavailable');
      }
    }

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

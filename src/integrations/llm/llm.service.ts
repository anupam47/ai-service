import type { z } from 'zod';

import { AppError } from '../../shared/errors/app-error.js';

import { LLM_INPUT_LIMITS } from './llm.constants.js';
import { getLLMProvider } from './llm.registry.js';
import { getLLMOperation, llmMetrics } from './llm.observability.js';

import { createLLMResponseSchema, parseLLMResponse } from './llm.schema.js';

import type {
  LLMGenerationOptions,
  LLMGenerationResult,
  LLMStructuredGenerationOptions,
  LLMStructuredGenerationResult,
} from './llm.types.js';

function validateGenerationOptions(options: LLMGenerationOptions): LLMGenerationOptions {
  if (options.prompt.length > LLM_INPUT_LIMITS.MAX_PROMPT_LENGTH) {
    throw new AppError(
      'LLM_PROMPT_TOO_LARGE',
      400,
      'AI generation prompt exceeds the allowed length',
    );
  }

  const prompt = options.prompt.trim();

  if (!prompt) {
    throw new AppError('LLM_EMPTY_PROMPT', 400, 'AI generation prompt is required');
  }

  if (options.systemInstruction === undefined) {
    return { prompt };
  }

  if (options.systemInstruction.length > LLM_INPUT_LIMITS.MAX_SYSTEM_INSTRUCTION_LENGTH) {
    throw new AppError(
      'LLM_SYSTEM_INSTRUCTION_TOO_LARGE',
      400,
      'AI system instruction exceeds the allowed length',
    );
  }

  return {
    prompt,
    systemInstruction: options.systemInstruction,
  };
}

export async function generateLLMText(options: LLMGenerationOptions): Promise<LLMGenerationResult> {
  const validatedOptions = validateGenerationOptions(options);

  const provider = getLLMProvider();

  return provider.generateText(validatedOptions);
}

export async function generateLLMStructured<TSchema extends z.ZodType>(
  options: LLMStructuredGenerationOptions<TSchema>,
): Promise<LLMStructuredGenerationResult<z.output<TSchema>>> {
  const validatedOptions = validateGenerationOptions(options);

  const responseSchema = createLLMResponseSchema(options.schema);

  const provider = getLLMProvider();

  const result = await provider.generateJson({
    ...validatedOptions,
    responseSchema,
  });

  const operation = getLLMOperation();

  try {
    const data = await parseLLMResponse(result.text, options.schema);

    llmMetrics.recordStructuredValidation(operation, true);

    return {
      data,
      provider: result.provider,
      model: result.model,
      usage: result.usage,
    };
  } catch (error) {
    llmMetrics.recordStructuredValidation(operation, false);

    throw error;
  }
}

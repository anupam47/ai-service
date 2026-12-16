import { AppError } from '../../shared/errors/app-error.js';

import { getLLMProvider } from './llm.registry.js';

import type { LLMGenerationOptions, LLMGenerationResult } from './llm.types.js';

export async function generateLLMText(options: LLMGenerationOptions): Promise<LLMGenerationResult> {
  const prompt = options.prompt.trim();

  if (!prompt) {
    throw new AppError('LLM_EMPTY_PROMPT', 400, 'AI generation prompt is required');
  }

  const provider = getLLMProvider();

  return provider.generateText({
    ...options,
    prompt,
  });
}

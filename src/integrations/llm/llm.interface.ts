import type { LLMGenerationOptions, LLMGenerationResult, LLMProviderName } from './llm.types.js';

export interface LLMProvider {
  readonly name: LLMProviderName;

  readonly generateText: (options: LLMGenerationOptions) => Promise<LLMGenerationResult>;
}

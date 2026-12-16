import type {
  LLMGenerationOptions,
  LLMGenerationResult,
  LLMJsonGenerationOptions,
  LLMProviderName,
} from './llm.types.js';

export interface LLMProvider {
  readonly name: LLMProviderName;

  readonly generateText: (options: LLMGenerationOptions) => Promise<LLMGenerationResult>;

  readonly generateJson: (options: LLMJsonGenerationOptions) => Promise<LLMGenerationResult>;
}

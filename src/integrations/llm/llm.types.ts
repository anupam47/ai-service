import type { z } from 'zod';

export type LLMProviderName = 'gemini';

export interface LLMGenerationOptions {
  prompt: string;
  systemInstruction?: string;
}

export interface LLMTokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface LLMGenerationResult {
  text: string;
  provider: LLMProviderName;
  model: string;
  usage: LLMTokenUsage;
}

export interface LLMJsonGenerationOptions extends LLMGenerationOptions {
  responseSchema: Record<string, unknown>;
}

export interface LLMStructuredGenerationOptions<
  TSchema extends z.ZodType,
> extends LLMGenerationOptions {
  schema: TSchema;
}

export interface LLMStructuredGenerationResult<TData> {
  data: TData;
  provider: LLMProviderName;
  model: string;
  usage: LLMTokenUsage;
}

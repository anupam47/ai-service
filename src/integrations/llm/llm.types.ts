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

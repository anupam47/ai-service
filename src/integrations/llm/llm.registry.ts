import { env } from '../../config/env.js';

import type { LLMProvider } from './llm.interface.js';
import type { LLMProviderName } from './llm.types.js';

import { geminiProvider } from './providers/gemini.provider.js';

const providers: Readonly<Record<LLMProviderName, LLMProvider>> = Object.freeze({
  gemini: geminiProvider,
});

export function getLLMProvider(name: LLMProviderName = env.LLM_PROVIDER): LLMProvider {
  return providers[name];
}

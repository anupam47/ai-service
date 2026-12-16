import { describe, expect, it, vi } from 'vitest';

const { mockGenerateText } = vi.hoisted(() => ({
  mockGenerateText: vi.fn(),
}));

vi.mock('../../src/config/env.js', () => ({
  env: {
    LLM_PROVIDER: 'gemini',
  },
}));

vi.mock('../../src/integrations/llm/providers/gemini.provider.js', () => ({
  geminiProvider: {
    name: 'gemini',
    generateText: mockGenerateText,
  },
}));

import { getLLMProvider } from '../../src/integrations/llm/llm.registry.js';
import { geminiProvider } from '../../src/integrations/llm/providers/gemini.provider.js';

describe('LLM provider registry', () => {
  it('returns the configured default provider', () => {
    const provider = getLLMProvider();

    expect(provider).toBe(geminiProvider);
    expect(provider.name).toBe('gemini');
  });

  it('returns an explicitly requested provider', () => {
    const provider = getLLMProvider('gemini');

    expect(provider).toBe(geminiProvider);
  });

  it('returns a provider implementing the generation contract', () => {
    const provider = getLLMProvider();

    expect(provider.name).toBe('gemini');
    expect(typeof provider.generateText).toBe('function');
    expect(provider.generateText).toBe(mockGenerateText);
  });

  it('returns the same provider instance across lookups', () => {
    const firstProvider = getLLMProvider();
    const secondProvider = getLLMProvider('gemini');

    expect(firstProvider).toBe(secondProvider);
  });

  it('does not trigger generation during provider selection', () => {
    getLLMProvider();
    getLLMProvider('gemini');

    expect(mockGenerateText).not.toHaveBeenCalled();
  });
});

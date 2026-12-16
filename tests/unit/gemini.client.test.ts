import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockEnv, mockConstructor } = vi.hoisted(() => ({
  mockEnv: {
    GEMINI_API_KEY: undefined as string | undefined,
    GEMINI_TIMEOUT_MS: 30000,
  },
  mockConstructor: vi.fn(),
}));

vi.mock('../../src/config/env.js', () => ({
  env: mockEnv,
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    readonly options: unknown;

    constructor(options: unknown) {
      this.options = options;
      mockConstructor(options);
    }
  },
}));

describe('Gemini client', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    mockEnv.GEMINI_API_KEY = undefined;
  });

  it('rejects initialization without an API key', async () => {
    const { getGeminiClient } =
      await import('../../src/integrations/llm/providers/gemini.client.js');

    expect(() => getGeminiClient()).toThrow('AI service is temporarily unavailable');

    expect(mockConstructor).not.toHaveBeenCalled();
  });

  it('initializes the SDK with configured options', async () => {
    mockEnv.GEMINI_API_KEY = 'test-api-key';

    const { getGeminiClient } =
      await import('../../src/integrations/llm/providers/gemini.client.js');

    getGeminiClient();

    expect(mockConstructor).toHaveBeenCalledExactlyOnceWith({
      apiKey: 'test-api-key',
      httpOptions: {
        timeout: 30000,
        retryOptions: {
          attempts: 1,
        },
      },
    });
  });

  it('reuses the same client instance', async () => {
    mockEnv.GEMINI_API_KEY = 'test-api-key';

    const { getGeminiClient } =
      await import('../../src/integrations/llm/providers/gemini.client.js');

    const firstClient = getGeminiClient();
    const secondClient = getGeminiClient();

    expect(firstClient).toBe(secondClient);
    expect(mockConstructor).toHaveBeenCalledTimes(1);
  });

  it('does not initialize the SDK during module import', async () => {
    mockEnv.GEMINI_API_KEY = 'test-api-key';

    await import('../../src/integrations/llm/providers/gemini.client.js');

    expect(mockConstructor).not.toHaveBeenCalled();
  });
});

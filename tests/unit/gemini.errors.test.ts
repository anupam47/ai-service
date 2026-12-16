import { ApiError } from '@google/genai';
import { describe, expect, it } from 'vitest';

import { AppError } from '../../src/shared/errors/app-error.js';
import { mapGeminiError } from '../../src/integrations/llm/providers/gemini.errors.js';

describe('Gemini error mapping', () => {
  it.each([
    [400, 502, 'GEMINI_INVALID_REQUEST'],
    [401, 503, 'GEMINI_AUTH_ERROR'],
    [403, 503, 'GEMINI_AUTH_ERROR'],
    [404, 503, 'GEMINI_MODEL_UNAVAILABLE'],
    [408, 504, 'GEMINI_TIMEOUT'],
    [429, 429, 'GEMINI_QUOTA_EXCEEDED'],
    [500, 503, 'GEMINI_SERVICE_UNAVAILABLE'],
    [502, 503, 'GEMINI_SERVICE_UNAVAILABLE'],
    [503, 503, 'GEMINI_SERVICE_UNAVAILABLE'],
    [504, 504, 'GEMINI_TIMEOUT'],
  ] as const)(
    'maps provider status %i to HTTP %i with code %s',
    (providerStatus, expectedStatus, expectedCode) => {
      const error = new ApiError({
        status: providerStatus,
        message: 'sensitive-provider-error',
      });

      const result = mapGeminiError(error);

      expect(result).toBeInstanceOf(AppError);
      expect(result.statusCode).toBe(expectedStatus);
      expect(result.code).toBe(expectedCode);

      expect(result.message).not.toContain('sensitive-provider-error');
    },
  );

  it.each(['AbortError', 'TimeoutError'])('maps %s to a timeout error', (errorName) => {
    const error = new Error('Request interrupted');

    error.name = errorName;

    const result = mapGeminiError(error);

    expect(result.statusCode).toBe(504);
    expect(result.code).toBe('GEMINI_TIMEOUT');
  });

  it('preserves existing application errors', () => {
    const error = new AppError('GEMINI_LOCAL_QUOTA_EXCEEDED', 429, 'AI usage limit reached');

    expect(mapGeminiError(error)).toBe(error);
  });

  it('safely maps unexpected errors', () => {
    const result = mapGeminiError(new Error('sensitive-internal-error'));

    expect(result.statusCode).toBe(502);
    expect(result.code).toBe('GEMINI_GENERATION_FAILED');

    expect(result.message).not.toContain('sensitive-internal-error');
  });

  it('handles non-Error values safely', () => {
    const result = mapGeminiError('unexpected failure');

    expect(result.statusCode).toBe(502);
    expect(result.code).toBe('GEMINI_GENERATION_FAILED');
  });
});

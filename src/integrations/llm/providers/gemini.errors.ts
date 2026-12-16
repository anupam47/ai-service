import { ApiError } from '@google/genai';

import { AppError } from '../../../shared/errors/app-error.js';

export function mapGeminiError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      return new AppError('GEMINI_TIMEOUT', 504, 'AI generation request timed out');
    }
  }

  if (error instanceof ApiError) {
    switch (error.status) {
      case 400:
        return new AppError(
          'GEMINI_INVALID_REQUEST',
          502,
          'AI provider rejected the generation request',
        );

      case 401:
      case 403:
        return new AppError('GEMINI_AUTH_ERROR', 503, 'AI service is temporarily unavailable');

      case 404:
        return new AppError('GEMINI_MODEL_UNAVAILABLE', 503, 'AI model is currently unavailable');

      case 408:
      case 504:
        return new AppError('GEMINI_TIMEOUT', 504, 'AI generation request timed out');

      case 429:
        return new AppError(
          'GEMINI_QUOTA_EXCEEDED',
          429,
          'AI usage limit reached. Please try again later.',
        );

      case 500:
      case 502:
      case 503:
        return new AppError(
          'GEMINI_SERVICE_UNAVAILABLE',
          503,
          'AI provider is temporarily unavailable',
        );
    }
  }

  return new AppError('GEMINI_GENERATION_FAILED', 502, 'Unable to generate AI response');
}

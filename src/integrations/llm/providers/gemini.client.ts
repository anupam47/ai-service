import { GoogleGenAI } from '@google/genai';

import { env } from '../../../config/env.js';
import { AppError } from '../../../shared/errors/app-error.js';

let geminiClient: GoogleGenAI | undefined;

export function getGeminiClient(): GoogleGenAI {
  if (geminiClient) {
    return geminiClient;
  }

  if (!env.GEMINI_API_KEY) {
    throw new AppError('GEMINI_NOT_CONFIGURED', 503, 'AI service is temporarily unavailable');
  }

  geminiClient = new GoogleGenAI({
    apiKey: env.GEMINI_API_KEY,
    httpOptions: {
      timeout: env.GEMINI_TIMEOUT_MS,
      retryOptions: {
        attempts: 1,
      },
    },
  });

  return geminiClient;
}

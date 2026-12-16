import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';

import { env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';

interface UserRateLimitOptions {
  windowMs: number;
  limit: number;
  message: string;
}

export function createUserRateLimiter(options: UserRateLimitOptions): RequestHandler {
  const limiter = rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,

    standardHeaders: 'draft-7',
    legacyHeaders: false,

    keyGenerator: (request) => {
      const userId = request.auth?.userId;

      if (!userId) {
        throw new AppError('AUTH_REQUIRED', 401, 'Authentication is required');
      }

      return userId;
    },

    handler: (_request, _response, next) => {
      next(new AppError('RATE_LIMIT_EXCEEDED', 429, options.message));
    },
  });

  return (request, response, next) => {
    if (!request.auth?.userId) {
      next(new AppError('AUTH_REQUIRED', 401, 'Authentication is required'));
      return;
    }

    return limiter(request, response, next);
  };
}

export const generalApiRateLimiter = createUserRateLimiter({
  windowMs: env.API_RATE_LIMIT_WINDOW_MS,
  limit: env.API_RATE_LIMIT_MAX,
  message: 'Too many requests. Please try again later.',
});

export const aiGenerationRateLimiter = createUserRateLimiter({
  windowMs: env.AI_RATE_LIMIT_WINDOW_MS,
  limit: env.AI_RATE_LIMIT_MAX,
  message: 'AI generation rate limit exceeded. Please try again later.',
});

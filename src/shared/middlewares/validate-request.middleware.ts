import type { RequestHandler } from 'express';
import type { z } from 'zod';

import { ValidationError } from '../errors/validation-error.js';

export function validateRequest(schema: z.ZodType): RequestHandler {
  return async (request, response, next): Promise<void> => {
    const body: unknown = request.body;

    const result = await schema.safeParseAsync({
      body,
      params: request.params,
      query: request.query,
    });

    if (!result.success) {
      const issues = result.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        code: issue.code,
      }));

      next(new ValidationError(issues));
      return;
    }

    response.locals.validated = result.data;

    next();
  };
}

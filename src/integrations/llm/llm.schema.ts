import { z } from 'zod';

import { AppError } from '../../shared/errors/app-error.js';

export function createLLMResponseSchema(schema: z.ZodType): Record<string, unknown> {
  try {
    return z.toJSONSchema(schema, {
      target: 'draft-7',
    });
  } catch {
    throw new AppError('LLM_SCHEMA_CONVERSION_FAILED', 500, 'Unable to prepare AI response schema');
  }
}

export async function parseLLMResponse<TSchema extends z.ZodType>(
  text: string,
  schema: TSchema,
): Promise<z.output<TSchema>> {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new AppError('LLM_INVALID_JSON_RESPONSE', 502, 'AI provider returned invalid JSON');
  }

  const result = await schema.safeParseAsync(parsed);

  if (!result.success) {
    throw new AppError(
      'LLM_RESPONSE_VALIDATION_FAILED',
      502,
      'AI response did not match the expected schema',
    );
  }

  return result.data;
}

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  createLLMResponseSchema,
  parseLLMResponse,
} from '../../src/integrations/llm/llm.schema.js';

const responseSchema = z.strictObject({
  question: z.string().trim().min(1),
  score: z.number().int().min(0).max(10),
});

describe('createLLMResponseSchema', () => {
  it('converts a Zod schema into JSON Schema', () => {
    const result = createLLMResponseSchema(responseSchema);

    expect(result).toMatchObject({
      type: 'object',
      properties: {
        question: {
          type: 'string',
        },
        score: {
          type: 'integer',
          minimum: 0,
          maximum: 10,
        },
      },
      required: ['question', 'score'],
      additionalProperties: false,
    });
  });

  it('generates Draft 7 JSON Schema', () => {
    const result = createLLMResponseSchema(responseSchema);

    expect(result.$schema).toBe('http://json-schema.org/draft-07/schema#');
  });

  it('preserves enum constraints', () => {
    const result = createLLMResponseSchema(z.enum(['beginner', 'intermediate', 'advanced']));

    expect(result).toMatchObject({
      type: 'string',
      enum: ['beginner', 'intermediate', 'advanced'],
    });
  });

  it('preserves array size constraints', () => {
    const result = createLLMResponseSchema(z.array(z.string()).min(2).max(5));

    expect(result).toMatchObject({
      type: 'array',
      minItems: 2,
      maxItems: 5,
      items: {
        type: 'string',
      },
    });
  });

  it('maps unsupported schema conversion errors', () => {
    const unsupportedSchema = z.date();

    expect(() => createLLMResponseSchema(unsupportedSchema)).toThrow(
      expect.objectContaining({
        code: 'LLM_SCHEMA_CONVERSION_FAILED',
        statusCode: 500,
      }),
    );
  });
});

describe('parseLLMResponse', () => {
  it('parses and validates a valid JSON response', async () => {
    const result = await parseLLMResponse(
      '{"question":"Explain React hooks","score":8}',
      responseSchema,
    );

    expect(result).toEqual({
      question: 'Explain React hooks',
      score: 8,
    });
  });

  it('returns normalized Zod output', async () => {
    const result = await parseLLMResponse(
      '{"question":"  Explain React hooks  ","score":8}',
      responseSchema,
    );

    expect(result.question).toBe('Explain React hooks');
  });

  it.each([0, 10])('accepts valid boundary score %i', async (score) => {
    const result = await parseLLMResponse(
      JSON.stringify({
        question: 'Explain React hooks',
        score,
      }),
      responseSchema,
    );

    expect(result.score).toBe(score);
  });

  it.each(['', 'not valid JSON', '{"question":', '```json\n{"question":"React","score":8}\n```'])(
    'rejects malformed JSON response: %s',
    async (text) => {
      await expect(parseLLMResponse(text, responseSchema)).rejects.toMatchObject({
        code: 'LLM_INVALID_JSON_RESPONSE',
        statusCode: 502,
      });
    },
  );

  it.each([
    {
      question: 'Explain React hooks',
      score: -1,
    },
    {
      question: 'Explain React hooks',
      score: 11,
    },
    {
      question: 'Explain React hooks',
      score: 8.5,
    },
    {
      question: 'Explain React hooks',
      score: '8',
    },
    {
      question: 'Explain React hooks',
    },
    {
      question: '   ',
      score: 8,
    },
    {
      question: 'Explain React hooks',
      score: 8,
      unexpectedField: true,
    },
    null,
    [],
  ])('rejects schema-invalid response: %j', async (input) => {
    await expect(parseLLMResponse(JSON.stringify(input), responseSchema)).rejects.toMatchObject({
      code: 'LLM_RESPONSE_VALIDATION_FAILED',
      statusCode: 502,
    });
  });

  it('does not expose raw malformed response content', async () => {
    await expect(
      parseLLMResponse('sensitive-provider-response', responseSchema),
    ).rejects.toMatchObject({
      code: 'LLM_INVALID_JSON_RESPONSE',
      message: 'AI provider returned invalid JSON',
    });
  });

  it('does not expose raw schema validation details', async () => {
    await expect(
      parseLLMResponse('{"question":"React hooks","score":"sensitive-value"}', responseSchema),
    ).rejects.toMatchObject({
      code: 'LLM_RESPONSE_VALIDATION_FAILED',
      message: 'AI response did not match the expected schema',
    });
  });

  it('supports asynchronous Zod validation', async () => {
    const asyncSchema = z.string().refine(async (value) => {
      await Promise.resolve();

      return value === 'valid';
    });

    await expect(parseLLMResponse('"valid"', asyncSchema)).resolves.toBe('valid');

    await expect(parseLLMResponse('"invalid"', asyncSchema)).rejects.toMatchObject({
      code: 'LLM_RESPONSE_VALIDATION_FAILED',
      statusCode: 502,
    });
  });
});

import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { validateRequest } from '../../src/shared/middlewares/validate-request.middleware.js';
import { errorHandler } from '../../src/shared/middlewares/error-handler.middleware.js';

const requestSchema = z.object({
  body: z.object({
    technology: z.string().trim().min(1),
    questionCount: z.number().int().min(1).max(10),
  }),
  params: z.object({
    id: z.string().regex(/^[a-fA-F0-9]{24}$/),
  }),
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
  }),
});

const validId = '507f1f77bcf86cd799439011';

const validBody = {
  technology: 'React',
  questionCount: 5,
};

const app = express();

app.use(express.json());

app.post('/validate/:id', validateRequest(requestSchema), (_req, res) => {
  const validated: unknown = res.locals.validated;

  res.status(200).json({
    success: true,
    data: validated,
  });
});

app.use(errorHandler);

describe('Request validation middleware', () => {
  it('accepts valid request data', async () => {
    const response = await request(app).post(`/validate/${validId}?page=2`).send(validBody);

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      success: true,
      data: {
        body: validBody,
        params: {
          id: validId,
        },
        query: {
          page: 2,
        },
      },
    });
  });

  it('rejects invalid request body', async () => {
    const response = await request(app).post(`/validate/${validId}`).send({
      technology: '',
      questionCount: 5,
    });

    expect(response.status).toBe(400);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: [
          {
            path: 'body.technology',
            code: 'too_small',
          },
        ],
      },
    });
  });

  it('rejects missing required fields', async () => {
    const response = await request(app).post(`/validate/${validId}`).send({});

    expect(response.status).toBe(400);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        details: [
          {
            path: 'body.technology',
            code: 'invalid_type',
          },
          {
            path: 'body.questionCount',
            code: 'invalid_type',
          },
        ],
      },
    });
  });

  it('rejects question count above the allowed limit', async () => {
    const response = await request(app)
      .post(`/validate/${validId}`)
      .send({
        ...validBody,
        questionCount: 11,
      });

    expect(response.status).toBe(400);

    expect(response.body).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        details: [
          {
            path: 'body.questionCount',
            code: 'too_big',
          },
        ],
      },
    });
  });

  it('rejects invalid route parameters', async () => {
    const response = await request(app).post('/validate/invalid-id').send(validBody);

    expect(response.status).toBe(400);

    expect(response.body).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        details: [
          {
            path: 'params.id',
            code: 'invalid_format',
          },
        ],
      },
    });
  });

  it('rejects invalid query parameters', async () => {
    const response = await request(app).post(`/validate/${validId}?page=0`).send(validBody);

    expect(response.status).toBe(400);

    expect(response.body).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        details: [
          {
            path: 'query.page',
            code: 'too_small',
          },
        ],
      },
    });
  });

  it('applies transformations and default values', async () => {
    const response = await request(app).post(`/validate/${validId}`).send({
      technology: '  React  ',
      questionCount: 5,
    });

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      data: {
        body: {
          technology: 'React',
          questionCount: 5,
        },
        query: {
          page: 1,
        },
      },
    });
  });

  it('removes unknown body fields from validated data', async () => {
    const response = await request(app)
      .post(`/validate/${validId}`)
      .send({
        ...validBody,
        role: 'superadmin',
        score: 100,
      });

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      success: true,
      data: {
        body: validBody,
        params: {
          id: validId,
        },
        query: {
          page: 1,
        },
      },
    });
  });

  it('does not expose invalid input in error responses', async () => {
    const sensitiveInput = 'sensitive-test-value';

    const response = await request(app).post(`/validate/${validId}`).send({
      technology: 'React',
      questionCount: sensitiveInput,
    });

    expect(response.status).toBe(400);
    expect(response.text).not.toContain(sensitiveInput);

    expect(response.body).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        details: [
          {
            path: 'body.questionCount',
            code: 'invalid_type',
          },
        ],
      },
    });
  });
});

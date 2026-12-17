import { describe, expect, it } from 'vitest';

import {
  startInterviewRequestSchema,
  interviewHistoryRequestSchema,
  activeInterviewsRequestSchema,
  getInterviewRequestSchema,
  submitInterviewAnswerRequestSchema,
  skipInterviewQuestionRequestSchema,
  nextInterviewQuestionRequestSchema,
  completeInterviewRequestSchema,
  abandonInterviewRequestSchema,
  getInterviewReportRequestSchema,
} from '../../src/modules/interview/interview.request.schema.js';

const sessionId = '507f1f77bcf86cd799439011';
const questionId = '507f1f77bcf86cd799439012';

const validConfig = {
  technology: 'React',
  experienceYears: 3,
  difficulty: 'intermediate',
  interviewType: 'technical',
  totalQuestions: 5,
};

const validStartRequest = {
  body: validConfig,
  params: {},
  query: {},
};

const validSessionRequest = {
  params: {
    id: sessionId,
  },
  query: {},
};

const validAnswerRequest = {
  ...validSessionRequest,
  body: {
    questionId,
    candidateAnswer: 'useEffect synchronizes external systems.',
  },
};

// Start interview

describe('startInterviewRequestSchema', () => {
  it('accepts a valid start request', () => {
    expect(startInterviewRequestSchema.parse(validStartRequest)).toEqual(validStartRequest);
  });

  it('applies the default question count', () => {
    const result = startInterviewRequestSchema.parse({
      ...validStartRequest,
      body: {
        technology: 'React',
        experienceYears: 3,
        difficulty: 'intermediate',
        interviewType: 'technical',
      },
    });

    expect(result.body.totalQuestions).toBe(5);
  });

  it('trims technology whitespace', () => {
    const result = startInterviewRequestSchema.parse({
      ...validStartRequest,
      body: {
        ...validConfig,
        technology: '  React  ',
      },
    });

    expect(result.body.technology).toBe('React');
  });

  it.each([1, 5, 10])('accepts question count %i', (totalQuestions) => {
    expect(
      startInterviewRequestSchema.safeParse({
        ...validStartRequest,
        body: {
          ...validConfig,
          totalQuestions,
        },
      }).success,
    ).toBe(true);
  });

  it.each([0, 0.5, 50])('accepts experience %j', (experienceYears) => {
    expect(
      startInterviewRequestSchema.safeParse({
        ...validStartRequest,
        body: {
          ...validConfig,
          experienceYears,
        },
      }).success,
    ).toBe(true);
  });

  it.each([
    { technology: '' },
    { technology: '   ' },
    { technology: 'a'.repeat(101) },
    { experienceYears: -1 },
    { experienceYears: 51 },
    { experienceYears: '3' },
    { difficulty: 'expert' },
    { interviewType: 'unknown' },
    { totalQuestions: 0 },
    { totalQuestions: 11 },
    { totalQuestions: 2.5 },
    { totalQuestions: '5' },
    { userId: sessionId },
    { role: 'superadmin' },
    { overallScore: 100 },
    { unexpectedField: true },
  ])('rejects invalid configuration: %j', (override) => {
    expect(
      startInterviewRequestSchema.safeParse({
        ...validStartRequest,
        body: {
          ...validConfig,
          ...override,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects missing required configuration', () => {
    expect(
      startInterviewRequestSchema.safeParse({
        ...validStartRequest,
        body: {},
      }).success,
    ).toBe(false);
  });

  it('rejects missing request body', () => {
    expect(
      startInterviewRequestSchema.safeParse({
        params: {},
        query: {},
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected route parameters', () => {
    expect(
      startInterviewRequestSchema.safeParse({
        ...validStartRequest,
        params: {
          id: sessionId,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected query parameters', () => {
    expect(
      startInterviewRequestSchema.safeParse({
        ...validStartRequest,
        query: {
          userId: sessionId,
        },
      }).success,
    ).toBe(false);
  });
});

// Interview history

describe('interviewHistoryRequestSchema', () => {
  it('applies default pagination', () => {
    const result = interviewHistoryRequestSchema.parse({
      params: {},
      query: {},
    });

    expect(result.query).toEqual({
      page: 1,
      limit: 10,
    });
  });

  it('transforms pagination strings into numbers', () => {
    const result = interviewHistoryRequestSchema.parse({
      params: {},
      query: {
        page: '2',
        limit: '20',
      },
    });

    expect(result.query).toEqual({
      page: 2,
      limit: 20,
    });
  });

  it.each(['in_progress', 'completed', 'abandoned'])('accepts status filter %s', (status) => {
    const result = interviewHistoryRequestSchema.parse({
      params: {},
      query: {
        status,
      },
    });

    expect(result.query.status).toBe(status);
  });

  it.each([
    { page: '0' },
    { page: '-1' },
    { page: '1.5' },
    { page: '01' },
    { page: '1e2' },
    { page: 'abc' },
    { page: '' },
    { page: ' 2 ' },
    { page: 2 },
    { page: ['1', '2'] },
    { page: '9007199254740992' },
    { page: '9007199254740991', limit: '50' },
    { limit: '0' },
    { limit: '51' },
    { limit: '2.5' },
    { limit: 10 },
    { status: 'pending' },
    { userId: sessionId },
    { unexpectedField: true },
  ])('rejects invalid history query: %j', (query) => {
    expect(
      interviewHistoryRequestSchema.safeParse({
        params: {},
        query,
      }).success,
    ).toBe(false);
  });

  it('accepts maximum page size', () => {
    const result = interviewHistoryRequestSchema.parse({
      params: {},
      query: {
        limit: '50',
      },
    });

    expect(result.query.limit).toBe(50);
  });

  it('rejects unexpected request body', () => {
    expect(
      interviewHistoryRequestSchema.safeParse({
        body: {
          userId: sessionId,
        },
        params: {},
        query: {},
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected route parameters', () => {
    expect(
      interviewHistoryRequestSchema.safeParse({
        params: {
          id: sessionId,
        },
        query: {},
      }).success,
    ).toBe(false);
  });
});

// Active interviews

describe('activeInterviewsRequestSchema', () => {
  it('applies default limit', () => {
    const result = activeInterviewsRequestSchema.parse({
      params: {},
      query: {},
    });

    expect(result.query.limit).toBe(10);
  });

  it.each(['1', '25', '50'])('accepts limit %s', (limit) => {
    const result = activeInterviewsRequestSchema.parse({
      params: {},
      query: {
        limit,
      },
    });

    expect(result.query.limit).toBe(Number(limit));
  });

  it.each([
    { limit: '0' },
    { limit: '-1' },
    { limit: '51' },
    { limit: '1.5' },
    { limit: 'abc' },
    { limit: 10 },
    { limit: ['1', '2'] },
    { page: '2' },
    { status: 'completed' },
    { userId: sessionId },
  ])('rejects invalid active query: %j', (query) => {
    expect(
      activeInterviewsRequestSchema.safeParse({
        params: {},
        query,
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected request body', () => {
    expect(
      activeInterviewsRequestSchema.safeParse({
        body: {
          userId: sessionId,
        },
        params: {},
        query: {},
      }).success,
    ).toBe(false);
  });
});

// Shared session request validation

describe.each([
  {
    name: 'getInterviewRequestSchema',
    schema: getInterviewRequestSchema,
  },
  {
    name: 'completeInterviewRequestSchema',
    schema: completeInterviewRequestSchema,
  },
  {
    name: 'abandonInterviewRequestSchema',
    schema: abandonInterviewRequestSchema,
  },
  {
    name: 'getInterviewReportRequestSchema',
    schema: getInterviewReportRequestSchema,
  },
])('$name', ({ schema }) => {
  it('accepts a valid session identifier', () => {
    expect(schema.safeParse(validSessionRequest).success).toBe(true);
  });

  it('accepts an empty request body', () => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        body: {},
      }).success,
    ).toBe(true);
  });

  it('accepts uppercase hexadecimal identifiers', () => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        params: {
          id: sessionId.toUpperCase(),
        },
      }).success,
    ).toBe(true);
  });

  it.each(['', 'invalid-id', 'a'.repeat(23), 'a'.repeat(25), 'g'.repeat(24), null, 123])(
    'rejects invalid session identifier %j',
    (id) => {
      expect(
        schema.safeParse({
          ...validSessionRequest,
          params: {
            id,
          },
        }).success,
      ).toBe(false);
    },
  );

  it('rejects missing session identifier', () => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        params: {},
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected body fields', () => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        body: {
          userId: sessionId,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected query fields', () => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        query: {
          userId: sessionId,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected route parameters', () => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        params: {
          id: sessionId,
          userId: sessionId,
        },
      }).success,
    ).toBe(false);
  });
});

// Submit answer

describe('submitInterviewAnswerRequestSchema', () => {
  it('accepts a valid answer request', () => {
    expect(submitInterviewAnswerRequestSchema.parse(validAnswerRequest)).toEqual(
      validAnswerRequest,
    );
  });

  it('trims candidate answer whitespace', () => {
    const result = submitInterviewAnswerRequestSchema.parse({
      ...validAnswerRequest,
      body: {
        questionId,
        candidateAnswer: '  React hooks  ',
      },
    });

    expect(result.body.candidateAnswer).toBe('React hooks');
  });

  it('accepts the maximum candidate answer length', () => {
    expect(
      submitInterviewAnswerRequestSchema.safeParse({
        ...validAnswerRequest,
        body: {
          questionId,
          candidateAnswer: 'a'.repeat(10000),
        },
      }).success,
    ).toBe(true);
  });

  it.each([
    { questionId: 'invalid-id' },
    { questionId: null },
    { candidateAnswer: '' },
    { candidateAnswer: '   ' },
    { candidateAnswer: 'a'.repeat(10001) },
    { candidateAnswer: 123 },
    { candidateAnswer: null },
    { score: 10 },
    { expectedAnswer: 'Injected answer' },
    { keyPoints: ['Injected key point'] },
    { evaluation: { score: 10 } },
    { userId: sessionId },
    { role: 'superadmin' },
  ])('rejects invalid answer fields: %j', (override) => {
    expect(
      submitInterviewAnswerRequestSchema.safeParse({
        ...validAnswerRequest,
        body: {
          ...validAnswerRequest.body,
          ...override,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects missing candidate answer', () => {
    expect(
      submitInterviewAnswerRequestSchema.safeParse({
        ...validAnswerRequest,
        body: {
          questionId,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects missing question identifier', () => {
    expect(
      submitInterviewAnswerRequestSchema.safeParse({
        ...validAnswerRequest,
        body: {
          candidateAnswer: 'React hooks',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects invalid session identifier', () => {
    expect(
      submitInterviewAnswerRequestSchema.safeParse({
        ...validAnswerRequest,
        params: {
          id: 'invalid-id',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected query fields', () => {
    expect(
      submitInterviewAnswerRequestSchema.safeParse({
        ...validAnswerRequest,
        query: {
          userId: sessionId,
        },
      }).success,
    ).toBe(false);
  });
});

// Skip question and generate next question

describe.each([
  {
    name: 'skipInterviewQuestionRequestSchema',
    schema: skipInterviewQuestionRequestSchema,
    referenceField: 'questionId',
  },
  {
    name: 'nextInterviewQuestionRequestSchema',
    schema: nextInterviewQuestionRequestSchema,
    referenceField: 'previousQuestionId',
  },
])('$name', ({ schema, referenceField }) => {
  it('accepts a valid question reference', () => {
    const input = {
      ...validSessionRequest,
      body: {
        [referenceField]: questionId,
      },
    };

    expect(schema.parse(input)).toEqual(input);
  });

  it.each(['', 'invalid-id', 'a'.repeat(23), 'a'.repeat(25), 'g'.repeat(24), null, 123])(
    'rejects invalid question reference %j',
    (value) => {
      expect(
        schema.safeParse({
          ...validSessionRequest,
          body: {
            [referenceField]: value,
          },
        }).success,
      ).toBe(false);
    },
  );

  it('rejects missing question reference', () => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        body: {},
      }).success,
    ).toBe(false);
  });

  it('rejects missing request body', () => {
    expect(schema.safeParse(validSessionRequest).success).toBe(false);
  });

  it('rejects invalid session identifier', () => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        params: {
          id: 'invalid-id',
        },
        body: {
          [referenceField]: questionId,
        },
      }).success,
    ).toBe(false);
  });

  it.each([
    { userId: sessionId },
    { score: 10 },
    { candidateAnswer: 'Injected answer' },
    { question: 'Injected question' },
    { difficulty: 'advanced' },
  ])('rejects unexpected body fields: %j', (override) => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        body: {
          [referenceField]: questionId,
          ...override,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected query fields', () => {
    expect(
      schema.safeParse({
        ...validSessionRequest,
        body: {
          [referenceField]: questionId,
        },
        query: {
          userId: sessionId,
        },
      }).success,
    ).toBe(false);
  });
});

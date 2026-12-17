import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { z } from 'zod';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { AppError } from '../../src/shared/errors/app-error.js';

import { InterviewSessionModel } from '../../src/modules/interview/interview.model.js';

import { findInterviewSessionById } from '../../src/modules/interview/interview.repository.js';

import type {
  InterviewQuestion,
  InterviewEvaluation,
  InterviewReport,
} from '../../src/modules/interview/interview.schema.js';

const mocks = vi.hoisted(() => ({
  generateInterviewQuestion: vi.fn(),
  generateAdaptiveInterviewQuestion: vi.fn(),
  evaluateInterviewAnswer: vi.fn(),
  generateInterviewReport: vi.fn(),
}));

vi.mock('../../src/modules/interview/interview.generation.js', () => ({
  generateInterviewQuestion: mocks.generateInterviewQuestion,
  generateAdaptiveInterviewQuestion: mocks.generateAdaptiveInterviewQuestion,
  evaluateInterviewAnswer: mocks.evaluateInterviewAnswer,
  generateInterviewReport: mocks.generateInterviewReport,
}));

const endpoint = '/api/v1/interviews';
const authorization = 'Bearer test-token';

let mongoServer: MongoMemoryServer;
let userId: string;

const config = {
  technology: 'React',
  experienceYears: 3,
  difficulty: 'intermediate',
  interviewType: 'technical',
  totalQuestions: 2,
} as const;

const firstQuestion: InterviewQuestion = {
  question: 'Explain the purpose of React useEffect.',
  topic: 'React Hooks',
  difficulty: 'intermediate',
  expectedAnswer: 'useEffect synchronizes external systems.',
  keyPoints: ['External synchronization', 'Dependency array'],
  maxScore: 10,
};

const secondQuestion: InterviewQuestion = {
  question: 'How do cleanup functions work in React?',
  topic: 'React Hooks',
  difficulty: 'intermediate',
  expectedAnswer: 'Cleanup functions release resources.',
  keyPoints: ['Resource cleanup', 'Effect lifecycle'],
  maxScore: 10,
};

const evaluation: InterviewEvaluation = {
  score: 8,
  feedback: 'Good understanding of React hooks.',
  strengths: ['External synchronization'],
  missingKeyPoints: ['Cleanup function'],
  improvedAnswer: 'useEffect supports synchronization and cleanup.',
};

const reportContent: InterviewReport = {
  summary: 'Good understanding of React hooks.',
  strengths: ['React fundamentals'],
  weaknesses: ['Effect cleanup'],
  recommendations: ['Practice cleanup functions.'],
};

const providerMetadata = {
  provider: 'gemini',
  model: 'internal-test-model',
  usage: {
    inputTokens: 100,
    outputTokens: 50,
    totalTokens: 150,
  },
} as const;

const candidateAnswer = 'useEffect handles side effects.';

const sessionResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.string(),
    currentQuestionIndex: z.number(),
    questions: z.array(
      z.object({
        id: z.string(),
        status: z.enum(['pending', 'answered', 'skipped']),
      }),
    ),
  }),
});

function mockAuthentication(authenticatedUserId: string, role = 'user'): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() =>
      Promise.resolve(
        Response.json({
          success: true,
          data: {
            userId: authenticatedUserId,
            sessionId: '550e8400-e29b-41d4-a716-446655440000',
            role,
            permissions: [],
            expiresAt: new Date(Date.now() + 600000).toISOString(),
          },
        }),
      ),
    ),
  );
}

function mockAuthenticationFailure(status: number): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() =>
      Promise.resolve(
        Response.json(
          {
            success: false,
            error: {
              code: 'AUTH_FAILURE',
              message: 'Authentication failed',
            },
          },
          { status },
        ),
      ),
    ),
  );
}

function mockQuestionGeneration(question: InterviewQuestion = firstQuestion): void {
  mocks.generateInterviewQuestion.mockResolvedValue({
    ...providerMetadata,
    data: question,
  });
}

function mockAnswerEvaluation(): void {
  mocks.evaluateInterviewAnswer.mockResolvedValue({
    ...providerMetadata,
    data: evaluation,
  });
}

async function startSession(totalQuestions = 2) {
  const response = await request(app)
    .post(endpoint)
    .set('Authorization', authorization)
    .send({
      ...config,
      totalQuestions,
    });

  expect(response.status).toBe(201);

  const { data } = sessionResponseSchema.parse(response.body);

  const question = data.questions[data.currentQuestionIndex];

  if (!question) {
    throw new Error('Current question is missing');
  }

  return {
    sessionId: data.id,
    questionId: question.id,
  };
}

async function answerQuestion(sessionId: string, questionId: string) {
  return request(app)
    .post(`${endpoint}/${sessionId}/answers`)
    .set('Authorization', authorization)
    .send({
      questionId,
      candidateAnswer,
    });
}

async function skipQuestion(sessionId: string, questionId: string) {
  return request(app)
    .post(`${endpoint}/${sessionId}/skip`)
    .set('Authorization', authorization)
    .send({
      questionId,
    });
}

async function generateNextQuestion(sessionId: string, previousQuestionId: string) {
  return request(app)
    .post(`${endpoint}/${sessionId}/next-question`)
    .set('Authorization', authorization)
    .send({
      previousQuestionId,
    });
}

async function completeInterviewForReport(): Promise<string> {
  const { sessionId, questionId } = await startSession(1);

  const answered = await answerQuestion(sessionId, questionId);
  expect(answered.status).toBe(200);

  const completed = await request(app)
    .post(`${endpoint}/${sessionId}/complete`)
    .set('Authorization', authorization);

  expect(completed.status).toBe(200);

  return sessionId;
}

async function generateReport(sessionId: string) {
  return request(app).post(`${endpoint}/${sessionId}/report`).set('Authorization', authorization);
}

function expectNoAICalls(): void {
  expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
  expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

  expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
}

// Isolated MongoDB lifecycle

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();

  await mongoose.connect(mongoServer.getUri(), {
    dbName: 'interview_security_test',
  });

  await InterviewSessionModel.init();
}, 60_000);

beforeEach(async () => {
  await InterviewSessionModel.deleteMany({});

  vi.resetAllMocks();

  userId = new Types.ObjectId().toHexString();

  mockAuthentication(userId);
  mockQuestionGeneration();
  mocks.generateAdaptiveInterviewQuestion.mockResolvedValue({
    ...providerMetadata,
    data: secondQuestion,
  });
  mockAnswerEvaluation();
  mocks.generateInterviewReport.mockResolvedValue({
    ...providerMetadata,
    data: reportContent,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await mongoose.disconnect();

  await mongoServer.stop();
});

// Authentication protection

describe('Interview authentication security', () => {
  const sessionId = '507f1f77bcf86cd799439011';
  const questionId = '507f1f77bcf86cd799439012';

  it.each([
    ['POST', ''],
    ['GET', ''],
    ['GET', '/active'],
    ['GET', `/${sessionId}`],
    ['POST', `/${sessionId}/answers`],
    ['POST', `/${sessionId}/skip`],
    ['POST', `/${sessionId}/next-question`],
    ['POST', `/${sessionId}/complete`],
    ['POST', `/${sessionId}/abandon`],
    ['GET', `/${sessionId}/report`],
    ['POST', `/${sessionId}/report`],
  ])('requires authentication for %s %s', async (method, path) => {
    const response =
      method === 'GET'
        ? await request(app).get(`${endpoint}${path}`)
        : await request(app).post(`${endpoint}${path}`).send({
            questionId,
          });

    expect(response.status).toBe(401);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_TOKEN_MISSING',
      },
    });

    expect(response.headers['cache-control']).toBe('no-store');

    expectNoAICalls();
  });

  it.each([
    'Basic test-token',
    'Bearer',
    'Bearer token another-token',
    'Bearer token,another-token',
  ])('rejects malformed authorization header %#', async (header) => {
    const response = await request(app).post(endpoint).set('Authorization', header).send(config);

    expect(response.status).toBe(401);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_HEADER_INVALID',
      },
    });

    expectNoAICalls();
  });

  it('rejects tokens rejected by the authentication service', async () => {
    mockAuthenticationFailure(401);

    const response = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send(config);

    expect(response.status).toBe(401);

    expectNoAICalls();

    expect(await InterviewSessionModel.countDocuments({})).toBe(0);
  });

  it('fails closed when authentication service is unavailable', async () => {
    mockAuthenticationFailure(503);

    const response = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send(config);

    expect(response.status).toBe(503);

    expectNoAICalls();

    expect(await InterviewSessionModel.countDocuments({})).toBe(0);
  });

  it('rejects an unsupported role from the authentication service', async () => {
    mockAuthentication(userId, 'guest');

    const response = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send(config);

    // Route-level RBAC rejects unsupported roles.
    expect(response.status).toBe(403);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_ROLE_FORBIDDEN',
      },
    });

    expectNoAICalls();

    expect(await InterviewSessionModel.countDocuments({})).toBe(0);
  });
});

// Ownership protection

describe('Interview ownership security', () => {
  it.each(['user', 'admin', 'superadmin', 'owner'])(
    'prevents cross-account retrieval for role %s',
    async (role) => {
      const { sessionId } = await startSession();

      mockAuthentication(new Types.ObjectId().toHexString(), role);

      const response = await request(app)
        .get(`${endpoint}/${sessionId}`)
        .set('Authorization', authorization);

      expect(response.status).toBe(404);

      expect(response.body).toMatchObject({
        success: false,
        error: {
          code: 'INTERVIEW_SESSION_NOT_FOUND',
        },
      });

      expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
      expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
    },
  );

  it.each(['answers', 'skip', 'next-question', 'complete', 'abandon'])(
    'prevents cross-account mutation through %s',
    async (action) => {
      const { sessionId, questionId } = await startSession();

      mockAuthentication(new Types.ObjectId().toHexString());

      const operation = request(app)
        .post(`${endpoint}/${sessionId}/${action}`)
        .set('Authorization', authorization);

      const response =
        action === 'answers'
          ? await operation.send({
              questionId,
              candidateAnswer,
            })
          : action === 'skip'
            ? await operation.send({
                questionId,
              })
            : action === 'next-question'
              ? await operation.send({
                  previousQuestionId: questionId,
                })
              : await operation;

      expect(response.status).toBe(404);

      expect(response.body).toMatchObject({
        success: false,
        error: {
          code: 'INTERVIEW_SESSION_NOT_FOUND',
        },
      });

      const stored = await findInterviewSessionById(userId, sessionId);

      expect(stored?.status).toBe('in_progress');
      expect(stored?.questions).toHaveLength(1);
      expect(stored?.questions[0]?.status).toBe('pending');

      expect(stored?.questions[0]?.candidateAnswer).toBeUndefined();

      expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();

      expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
      expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
    },
  );

  it('prevents cross-account report retrieval', async () => {
    const { sessionId } = await startSession();

    mockAuthentication(new Types.ObjectId().toHexString());

    const response = await request(app)
      .get(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(response.status).toBe(404);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_SESSION_NOT_FOUND',
      },
    });
  });

  it('does not expose another user’s active interviews', async () => {
    await startSession();

    mockAuthentication(new Types.ObjectId().toHexString());

    const response = await request(app)
      .get(`${endpoint}/active`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      success: true,
      data: [],
    });
  });
});

// Request validation and tampering

describe('Interview request security', () => {
  it.each([
    { userId: '507f1f77bcf86cd799439011' },
    { role: 'superadmin' },
    { status: 'completed' },
    { overallScore: 100 },
    { questions: [] },
    { expectedAnswer: 'Client-controlled answer' },
    { generationMetadata: {} },
    { schemaVersion: 999 },
  ])('rejects unauthorized session creation field %#', async (extraFields) => {
    const response = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send({
        ...config,
        ...extraFields,
      });

    expect(response.status).toBe(400);

    expectNoAICalls();

    expect(await InterviewSessionModel.countDocuments({})).toBe(0);
  });

  it.each([
    { score: 10 },
    { expectedAnswer: 'Client-controlled answer' },
    { keyPoints: ['Client-controlled point'] },
    { evaluation: { score: 10 } },
    { userId: '507f1f77bcf86cd799439011' },
    { status: 'answered' },
    { evaluationMetadata: {} },
  ])('rejects unauthorized answer submission field %#', async (extraFields) => {
    const { sessionId, questionId } = await startSession();

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/answers`)
      .set('Authorization', authorization)
      .send({
        questionId,
        candidateAnswer,
        ...extraFields,
      });

    expect(response.status).toBe(400);

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions[0]?.status).toBe('pending');

    expect(stored?.questions[0]?.evaluation).toBeUndefined();
  });

  it.each(['invalid-id', '123', '507f1f77bcf86cd79943901z'])(
    'rejects malformed session identifier %s',
    async (sessionId) => {
      const response = await request(app)
        .get(`${endpoint}/${sessionId}`)
        .set('Authorization', authorization);

      expect(response.status).toBe(400);

      expectNoAICalls();
    },
  );

  it('rejects object-based query injection', async () => {
    const response = await request(app)
      .get(endpoint)
      .query({
        'status[$ne]': 'abandoned',
      })
      .set('Authorization', authorization);

    expect(response.status).toBe(400);

    expectNoAICalls();
  });

  it('rejects object-based question identifier injection', async () => {
    const { sessionId } = await startSession();

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/answers`)
      .set('Authorization', authorization)
      .send({
        questionId: {
          $ne: null,
        },
        candidateAnswer,
      });

    expect(response.status).toBe(400);

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON on interview endpoints', async () => {
    const response = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .set('Content-Type', 'application/json')
      .send('{"technology":');

    expect(response.status).toBe(400);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INVALID_JSON',
      },
    });

    expectNoAICalls();
  });

  it('rejects oversized interview request bodies', async () => {
    const response = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send({
        ...config,
        technology: 'a'.repeat(1024 * 1024 + 1),
      });

    expect(response.status).toBe(413);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
      },
    });

    expectNoAICalls();
  });
});

// Rate limiting

describe('Interview rate limiting', () => {
  it('enforces the configured AI generation rate limit', async () => {
    for (let index = 0; index < env.AI_RATE_LIMIT_MAX; index += 1) {
      await startSession();
    }

    const response = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send(config);

    expect(response.status).toBe(429);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'AI generation rate limit exceeded. Please try again later.',
      },
    });

    expect(response.headers['retry-after']).toBeDefined();

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(env.AI_RATE_LIMIT_MAX);

    expect(await InterviewSessionModel.countDocuments({})).toBe(env.AI_RATE_LIMIT_MAX);
  });

  it('enforces the configured general API rate limit', async () => {
    for (let index = 0; index < env.API_RATE_LIMIT_MAX; index += 1) {
      const response = await request(app).get(endpoint).set('Authorization', authorization);

      expect(response.status).toBe(200);
    }

    const response = await request(app).get(endpoint).set('Authorization', authorization);

    expect(response.status).toBe(429);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
      },
    });

    expect(response.headers['retry-after']).toBeDefined();

    expectNoAICalls();
  });

  it('isolates AI rate limits between authenticated users', async () => {
    for (let index = 0; index < env.AI_RATE_LIMIT_MAX; index += 1) {
      await startSession();
    }

    const blocked = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send(config);

    expect(blocked.status).toBe(429);

    mockAuthentication(new Types.ObjectId().toHexString());

    await startSession();

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(env.AI_RATE_LIMIT_MAX + 1);
  });

  it('keeps general API access available after AI limit exhaustion', async () => {
    for (let index = 0; index < env.AI_RATE_LIMIT_MAX; index += 1) {
      await startSession();
    }

    const blocked = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send(config);

    expect(blocked.status).toBe(429);

    const history = await request(app).get(endpoint).set('Authorization', authorization);

    expect(history.status).toBe(200);

    const active = await request(app).get(`${endpoint}/active`).set('Authorization', authorization);

    expect(active.status).toBe(200);
  });
});

// AI provider failure handling

const providerFailures = [
  {
    code: 'GEMINI_TIMEOUT',
    status: 504,
    message: 'AI generation timed out',
  },
  {
    code: 'GEMINI_QUOTA_EXCEEDED',
    status: 429,
    message: 'AI quota exceeded',
  },
  {
    code: 'GEMINI_SERVICE_UNAVAILABLE',
    status: 503,
    message: 'AI service unavailable',
  },
  {
    code: 'LLM_RESPONSE_VALIDATION_FAILED',
    status: 502,
    message: 'AI response validation failed',
  },
] as const;

describe('Interview provider failure recovery', () => {
  it.each(providerFailures)(
    'does not persist a session after $code',
    async ({ code, status, message }) => {
      mocks.generateInterviewQuestion.mockRejectedValue(new AppError(code, status, message));

      const response = await request(app)
        .post(endpoint)
        .set('Authorization', authorization)
        .send(config);

      expect(response.status).toBe(status);

      expect(response.body).toEqual({
        success: false,
        error: {
          code,
          message,
        },
      });

      expect(await InterviewSessionModel.countDocuments({})).toBe(0);

      expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    },
  );

  it.each(providerFailures)(
    'preserves a pending question after evaluation failure $code',
    async ({ code, status, message }) => {
      const { sessionId, questionId } = await startSession();

      mocks.evaluateInterviewAnswer.mockRejectedValue(new AppError(code, status, message));

      const response = await answerQuestion(sessionId, questionId);

      expect(response.status).toBe(status);

      expect(response.body).toMatchObject({
        success: false,
        error: {
          code,
        },
      });

      const stored = await findInterviewSessionById(userId, sessionId);

      expect(stored?.status).toBe('in_progress');
      expect(stored?.questions[0]?.status).toBe('pending');

      expect(stored?.questions[0]?.candidateAnswer).toBeUndefined();

      expect(stored?.questions[0]?.evaluation).toBeUndefined();

      expect(stored?.questions[0]?.evaluationMetadata).toBeUndefined();

      expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);
    },
  );

  it('allows explicit answer resubmission after a provider failure', async () => {
    const { sessionId, questionId } = await startSession();

    mocks.evaluateInterviewAnswer.mockRejectedValueOnce(
      new AppError('GEMINI_TIMEOUT', 504, 'AI generation timed out'),
    );

    const failed = await answerQuestion(sessionId, questionId);

    expect(failed.status).toBe(504);

    const recovered = await answerQuestion(sessionId, questionId);

    expect(recovered.status).toBe(200);

    expect(recovered.body).toMatchObject({
      success: true,
      data: {
        questions: [
          {
            id: questionId,
            status: 'answered',
            evaluation: {
              score: 8,
            },
          },
        ],
      },
    });

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(2);
  });

  it('preserves the resolved question when next-question generation fails', async () => {
    const { sessionId, questionId } = await startSession();

    const answered = await answerQuestion(sessionId, questionId);

    expect(answered.status).toBe(200);

    mocks.generateAdaptiveInterviewQuestion.mockRejectedValue(
      new AppError('GEMINI_SERVICE_UNAVAILABLE', 503, 'AI service unavailable'),
    );

    const failed = await generateNextQuestion(sessionId, questionId);

    expect(failed.status).toBe(503);

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.status).toBe('in_progress');
    expect(stored?.questions).toHaveLength(1);
    expect(stored?.currentQuestionIndex).toBe(0);
    expect(stored?.questions[0]?.status).toBe('answered');
    expect(stored?.questions[0]?.evaluation?.score).toBe(8);

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).toHaveBeenCalledTimes(1);
  });

  it('allows explicit adaptive generation retry after provider recovery', async () => {
    const { sessionId, questionId } = await startSession();

    const answered = await answerQuestion(sessionId, questionId);
    expect(answered.status).toBe(200);

    mocks.generateAdaptiveInterviewQuestion.mockRejectedValueOnce(
      new AppError('GEMINI_TIMEOUT', 504, 'AI generation timed out'),
    );

    const failed = await generateNextQuestion(sessionId, questionId);

    expect(failed.status).toBe(504);
    expect(failed.body).toMatchObject({
      success: false,
      error: { code: 'GEMINI_TIMEOUT' },
    });

    const beforeRetry = await findInterviewSessionById(userId, sessionId);

    expect(beforeRetry?.questions).toHaveLength(1);
    expect(beforeRetry?.questions[0]?.status).toBe('answered');
    expect(beforeRetry?.currentQuestionIndex).toBe(0);

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).toHaveBeenCalledTimes(1);

    const recovered = await generateNextQuestion(sessionId, questionId);

    expect(recovered.status).toBe(200);
    expect(recovered.body).toMatchObject({
      success: true,
      data: {
        currentQuestionIndex: 1,
        questions: [
          { id: questionId, status: 'answered' },
          { question: secondQuestion.question, status: 'pending' },
        ],
      },
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions).toHaveLength(2);
    expect(stored?.questions[0]?.evaluation?.score).toBe(8);
    expect(stored?.currentQuestionIndex).toBe(1);
    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).toHaveBeenCalledTimes(2);
    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);
  });

  it('allows explicit next-question retry after provider recovery', async () => {
    const { sessionId, questionId } = await startSession();

    const skipped = await skipQuestion(sessionId, questionId);

    expect(skipped.status).toBe(200);

    mocks.generateInterviewQuestion.mockRejectedValueOnce(
      new AppError('GEMINI_TIMEOUT', 504, 'AI generation timed out'),
    );

    const failed = await generateNextQuestion(sessionId, questionId);

    expect(failed.status).toBe(504);

    mockQuestionGeneration(secondQuestion);

    const recovered = await generateNextQuestion(sessionId, questionId);

    expect(recovered.status).toBe(200);

    expect(recovered.body).toMatchObject({
      success: true,
      data: {
        currentQuestionIndex: 1,
        questions: [
          {
            status: 'skipped',
          },
          {
            status: 'pending',
            question: secondQuestion.question,
          },
        ],
      },
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions).toHaveLength(2);

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(3);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });
});

// Error sanitization

describe('Interview error sanitization', () => {
  it('does not expose unexpected provider error details', async () => {
    mocks.generateInterviewQuestion.mockRejectedValue(
      new Error('sensitive-provider-internal-error'),
    );

    const response = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send(config);

    expect(response.status).toBe(500);

    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });

    expect(response.text).not.toContain('sensitive-provider-internal-error');

    expect(response.text).not.toContain('stack');

    expect(await InterviewSessionModel.countDocuments({})).toBe(0);
  });

  it('does not expose rejected sensitive request values', async () => {
    const sensitiveValue = 'private-test-value';

    const response = await request(app)
      .post(endpoint)
      .set('Authorization', authorization)
      .send({
        ...config,
        apiKey: sensitiveValue,
      });

    expect(response.status).toBe(400);

    expect(response.text).not.toContain(sensitiveValue);

    expectNoAICalls();
  });

  it('prevents caching of interview error responses', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const response = await request(app)
      .get(`${endpoint}/${missingId}`)
      .set('Authorization', authorization);

    expect(response.status).toBe(404);

    expect(response.headers['cache-control']).toBe('no-store');
  });
});

// Concurrent request protection

describe('Interview concurrent request security', () => {
  it('prevents duplicate answer persistence', async () => {
    const { sessionId, questionId } = await startSession();

    const responses = await Promise.all([
      answerQuestion(sessionId, questionId),
      answerQuestion(sessionId, questionId),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((left, right) => left - right);

    expect(statuses).toEqual([200, 409]);

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions).toHaveLength(1);
    expect(stored?.questions[0]?.status).toBe('answered');

    expect(stored?.questions[0]?.evaluation?.score).toBe(8);

    expect(stored?.questions[0]?.candidateAnswer).toBe(candidateAnswer);

    // Concurrent requests may both reach the provider.
    // Only one answer must be persisted.
    expect(mocks.evaluateInterviewAnswer.mock.calls.length).toBeGreaterThanOrEqual(1);

    expect(mocks.evaluateInterviewAnswer.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('prevents duplicate question persistence', async () => {
    const { sessionId, questionId } = await startSession();

    const skipped = await skipQuestion(sessionId, questionId);

    expect(skipped.status).toBe(200);

    mockQuestionGeneration(secondQuestion);

    const responses = await Promise.all([
      generateNextQuestion(sessionId, questionId),
      generateNextQuestion(sessionId, questionId),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((left, right) => left - right);

    expect(statuses).toEqual([200, 409]);

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions).toHaveLength(2);
    expect(stored?.currentQuestionIndex).toBe(1);
    expect(stored?.questions[0]?.status).toBe('skipped');
    expect(stored?.questions[1]?.status).toBe('pending');
    expect(stored?.questions[1]?.questionNumber).toBe(2);

    expect(mocks.generateInterviewQuestion.mock.calls.length).toBeGreaterThanOrEqual(2);

    expect(mocks.generateInterviewQuestion.mock.calls.length).toBeLessThanOrEqual(3);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it('prevents duplicate adaptive question persistence', async () => {
    const { sessionId, questionId } = await startSession();

    const answered = await answerQuestion(sessionId, questionId);
    expect(answered.status).toBe(200);

    const responses = await Promise.all([
      generateNextQuestion(sessionId, questionId),
      generateNextQuestion(sessionId, questionId),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((left, right) => left - right);

    expect(statuses).toEqual([200, 409]);

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions).toHaveLength(2);
    expect(stored?.currentQuestionIndex).toBe(1);
    expect(stored?.questions[0]?.status).toBe('answered');
    expect(stored?.questions[0]?.evaluation?.score).toBe(8);
    expect(stored?.questions[1]?.status).toBe('pending');
    expect(stored?.questions[1]?.questionNumber).toBe(2);
    expect(stored?.questions[1]?.question).toBe(secondQuestion.question);

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(mocks.generateAdaptiveInterviewQuestion.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('prevents duplicate skip persistence', async () => {
    const { sessionId, questionId } = await startSession();

    const responses = await Promise.all([
      skipQuestion(sessionId, questionId),
      skipQuestion(sessionId, questionId),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((left, right) => left - right);

    expect(statuses).toEqual([200, 409]);

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions).toHaveLength(1);
    expect(stored?.questions[0]?.status).toBe('skipped');

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });
});

// Report generation security

describe('Interview report generation security', () => {
  it.each(['user', 'admin', 'superadmin', 'owner'])(
    'prevents cross-account report generation for role %s',
    async (role) => {
      const sessionId = await completeInterviewForReport();

      mockAuthentication(new Types.ObjectId().toHexString(), role);

      const response = await generateReport(sessionId);

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({
        success: false,
        error: { code: 'INTERVIEW_SESSION_NOT_FOUND' },
      });
      expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

      const stored = await findInterviewSessionById(userId, sessionId);

      expect(stored?.status).toBe('completed');
      expect(stored?.report).toBeUndefined();
    },
  );

  it.each([
    { userId: '507f1f77bcf86cd799439011' },
    { overallScore: 100 },
    { earnedScore: 100 },
    { report: { summary: 'Forged report' } },
    { evaluations: [{ score: 10 }] },
    { generationMetadata: {} },
  ])('rejects client-controlled report fields %#', async (body) => {
    const sessionId = await completeInterviewForReport();

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization)
      .send(body);

    expect(response.status).toBe(400);
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

    const stored = await findInterviewSessionById(userId, sessionId);
    expect(stored?.report).toBeUndefined();
  });

  it('rejects an invalid report session identifier', async () => {
    const response = await generateReport('invalid-id');

    expect(response.status).toBe(400);
    expectNoAICalls();
  });

  it('rejects client-controlled report query parameters', async () => {
    const sessionId = await completeInterviewForReport();

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/report`)
      .query({ overallScore: 100 })
      .set('Authorization', authorization);

    expect(response.status).toBe(400);
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

    const stored = await findInterviewSessionById(userId, sessionId);
    expect(stored?.report).toBeUndefined();
  });

  it('rejects report generation when the shared AI rate limit is exhausted', async () => {
    const sessionId = await completeInterviewForReport();

    // Starting and answering the completed interview consumed two AI requests.
    for (let index = 2; index < env.AI_RATE_LIMIT_MAX; index += 1) {
      await startSession();
    }

    const response = await generateReport(sessionId);

    expect(response.status).toBe(429);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'RATE_LIMIT_EXCEEDED' },
    });
    expect(response.headers['retry-after']).toBeDefined();
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

    const stored = await findInterviewSessionById(userId, sessionId);
    expect(stored?.report).toBeUndefined();

    const retrieved = await request(app)
      .get(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(retrieved.status).toBe(404);
    expect(retrieved.body).toMatchObject({
      success: false,
      error: { code: 'INTERVIEW_REPORT_NOT_AVAILABLE' },
    });
  });

  it.each(providerFailures)(
    'preserves a completed session without a report after $code',
    async ({ code, status, message }) => {
      const sessionId = await completeInterviewForReport();

      mocks.generateInterviewReport.mockRejectedValue(new AppError(code, status, message));

      const response = await generateReport(sessionId);

      expect(response.status).toBe(status);
      expect(response.body).toMatchObject({
        success: false,
        error: { code, message },
      });

      const stored = await findInterviewSessionById(userId, sessionId);

      expect(stored?.status).toBe('completed');
      expect(stored?.report).toBeUndefined();
      expect(stored?.questions[0]?.evaluation?.score).toBe(8);
      expect(mocks.generateInterviewReport).toHaveBeenCalledTimes(1);
    },
  );

  it('allows an explicit report retry after provider recovery', async () => {
    const sessionId = await completeInterviewForReport();

    mocks.generateInterviewReport.mockRejectedValueOnce(
      new AppError('GEMINI_TIMEOUT', 504, 'AI generation timed out'),
    );

    const failed = await generateReport(sessionId);

    expect(failed.status).toBe(504);

    const beforeRetry = await findInterviewSessionById(userId, sessionId);
    expect(beforeRetry?.status).toBe('completed');
    expect(beforeRetry?.report).toBeUndefined();

    const recovered = await generateReport(sessionId);

    expect(recovered.status).toBe(200);
    expect(recovered.body).toMatchObject({
      success: true,
      data: { overallScore: 80, summary: reportContent.summary },
    });
    expect(mocks.generateInterviewReport).toHaveBeenCalledTimes(2);

    const stored = await findInterviewSessionById(userId, sessionId);
    expect(stored?.report?.overallScore).toBe(80);
  });

  it('sanitizes unexpected report provider failures', async () => {
    const sessionId = await completeInterviewForReport();

    mocks.generateInterviewReport.mockRejectedValue(new Error('private-report-provider-error'));

    const response = await generateReport(sessionId);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });
    expect(response.text).not.toContain('private-report-provider-error');
    expect(response.text).not.toContain('stack');
    expect(response.headers['cache-control']).toBe('no-store');

    const stored = await findInterviewSessionById(userId, sessionId);
    expect(stored?.report).toBeUndefined();
  });

  it('returns the same persisted report for concurrent generation requests', async () => {
    const sessionId = await completeInterviewForReport();

    mocks.generateInterviewReport
      .mockResolvedValueOnce({
        ...providerMetadata,
        data: { ...reportContent, summary: 'First generated report.' },
      })
      .mockResolvedValueOnce({
        ...providerMetadata,
        data: { ...reportContent, summary: 'Second generated report.' },
      });

    const [first, second] = await Promise.all([
      generateReport(sessionId),
      generateReport(sessionId),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);

    const retrieved = await request(app)
      .get(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(retrieved.status).toBe(200);
    expect(retrieved.body).toEqual(first.body);

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.report?.overallScore).toBe(80);
    expect(stored?.questions).toHaveLength(1);
    expect(await InterviewSessionModel.countDocuments({})).toBe(1);

    expect(mocks.generateInterviewReport.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(mocks.generateInterviewReport.mock.calls.length).toBeLessThanOrEqual(2);
  });
});

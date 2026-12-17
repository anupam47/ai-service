import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { z } from 'zod';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../../src/app.js';

import { InterviewSessionModel } from '../../src/modules/interview/interview.model.js';

import {
  findInterviewSessionById,
  saveInterviewReport,
} from '../../src/modules/interview/interview.repository.js';

import type {
  InterviewQuestion,
  InterviewEvaluation,
  InterviewReport,
} from '../../src/modules/interview/interview.schema.js';

import type { InterviewReportDocument } from '../../src/modules/interview/interview.types.js';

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
  expectedAnswer: 'Cleanup functions release resources and subscriptions.',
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

// Runtime response parsing avoids unsafe response.body access.

const questionResponseSchema = z.object({
  id: z.string(),
  question: z.string(),
  questionNumber: z.number(),
  status: z.enum(['pending', 'answered', 'skipped']),
});

const sessionResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.string(),
    status: z.enum(['in_progress', 'completed', 'abandoned']),
    currentQuestionIndex: z.number(),
    questions: z.array(questionResponseSchema),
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
            permissions: ['interview:create', 'interview:read'],
            expiresAt: new Date(Date.now() + 600000).toISOString(),
          },
        }),
      ),
    ),
  );
}

function getCurrentQuestionId(body: unknown): string {
  const { data } = sessionResponseSchema.parse(body);

  const question = data.questions[data.currentQuestionIndex];

  if (!question) {
    throw new Error('Current question is missing');
  }

  return question.id;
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

  return {
    sessionId: data.id,
    questionId: getCurrentQuestionId(response.body),
    response,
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

async function completeSession(sessionId: string) {
  return request(app).post(`${endpoint}/${sessionId}/complete`).set('Authorization', authorization);
}

// Isolated MongoDB lifecycle

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();

  await mongoose.connect(mongoServer.getUri(), {
    dbName: 'interview_api_test',
  });

  await InterviewSessionModel.init();
}, 60_000);

beforeEach(async () => {
  await InterviewSessionModel.deleteMany({});

  vi.resetAllMocks();

  // Each test receives a fresh user to isolate rate-limit counters.
  userId = new Types.ObjectId().toHexString();

  mockAuthentication(userId);

  mocks.generateInterviewQuestion.mockResolvedValue({
    ...providerMetadata,
    data: firstQuestion,
  });

  mocks.generateAdaptiveInterviewQuestion.mockResolvedValue({
    ...providerMetadata,
    data: secondQuestion,
  });

  mocks.evaluateInterviewAnswer.mockResolvedValue({
    ...providerMetadata,
    data: evaluation,
  });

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

// POST /api/v1/interviews

describe('POST /api/v1/interviews', () => {
  it('starts an interview and persists its first question', async () => {
    const { sessionId, response } = await startSession();

    expect(response.body).toMatchObject({
      success: true,
      data: {
        id: sessionId,
        config,
        status: 'in_progress',
        currentQuestionIndex: 0,
        reportAvailable: false,
        progress: {
          totalQuestions: 2,
          generatedQuestions: 1,
          answeredQuestions: 0,
          skippedQuestions: 0,
          resolvedQuestions: 0,
          remainingQuestions: 2,
          percentage: 0,
        },
        questions: [
          {
            questionNumber: 1,
            question: firstQuestion.question,
            status: 'pending',
            maxScore: 10,
          },
        ],
      },
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored).not.toBeNull();
    expect(stored?.userId.toHexString()).toBe(userId);

    expect(stored?.questions[0]?.expectedAnswer).toBe(firstQuestion.expectedAnswer);

    expect(stored?.questions[0]?.keyPoints).toEqual(firstQuestion.keyPoints);

    expect(stored?.questions[0]?.generationMetadata.model).toBe(providerMetadata.model);

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it('does not expose pending answers or internal metadata', async () => {
    const { response } = await startSession();

    const serialized = JSON.stringify(response.body);

    expect(serialized).not.toContain(firstQuestion.expectedAnswer);

    expect(serialized).not.toContain('"keyPoints"');
    expect(serialized).not.toContain('"userId"');
    expect(serialized).not.toContain('"_id"');
    expect(serialized).not.toContain('"__v"');
    expect(serialized).not.toContain('"schemaVersion"');
    expect(serialized).not.toContain('"generationMetadata"');
    expect(serialized).not.toContain(providerMetadata.model);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('applies the default question count', async () => {
    const response = await request(app).post(endpoint).set('Authorization', authorization).send({
      technology: 'React',
      experienceYears: 3,
      difficulty: 'intermediate',
      interviewType: 'technical',
    });

    expect(response.status).toBe(201);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        config: {
          totalQuestions: 5,
        },
        progress: {
          totalQuestions: 5,
          remainingQuestions: 5,
        },
      },
    });
  });

  it.each(['user', 'admin', 'superadmin', 'owner'])(
    'allows authenticated role %s',
    async (role) => {
      mockAuthentication(userId, role);

      await startSession();

      expect(
        await InterviewSessionModel.countDocuments({
          userId: new Types.ObjectId(userId),
        }),
      ).toBe(1);
    },
  );
});

// GET /api/v1/interviews

describe('GET /api/v1/interviews', () => {
  it('returns empty history with default pagination', async () => {
    const response = await request(app).get(endpoint).set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      success: true,
      data: {
        sessions: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      },
    });
  });

  it('returns paginated session summaries', async () => {
    await startSession();
    await startSession();
    await startSession();

    const response = await request(app)
      .get(endpoint)
      .query({
        page: '1',
        limit: '2',
      })
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    const historySchema = z.object({
      success: z.literal(true),
      data: z.object({
        sessions: z.array(z.unknown()),
        pagination: z.object({
          page: z.number(),
          limit: z.number(),
          total: z.number(),
          totalPages: z.number(),
          hasNextPage: z.boolean(),
          hasPreviousPage: z.boolean(),
        }),
      }),
    });

    const { data } = historySchema.parse(response.body);

    expect(data.sessions).toHaveLength(2);

    expect(data.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    for (const session of data.sessions) {
      expect(session).not.toHaveProperty('questions');
      expect(session).not.toHaveProperty('report');
      expect(session).not.toHaveProperty('userId');
    }
  });

  it('filters interview history by status', async () => {
    const active = await startSession();
    const abandoned = await startSession();

    const abandonResponse = await request(app)
      .post(`${endpoint}/${abandoned.sessionId}/abandon`)
      .set('Authorization', authorization);

    expect(abandonResponse.status).toBe(200);

    const response = await request(app)
      .get(endpoint)
      .query({
        status: 'in_progress',
      })
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        sessions: [
          {
            id: active.sessionId,
            status: 'in_progress',
          },
        ],
        pagination: {
          total: 1,
        },
      },
    });
  });

  it('returns only sessions belonging to the authenticated user', async () => {
    const owned = await startSession();

    const otherUserId = new Types.ObjectId().toHexString();

    mockAuthentication(otherUserId);

    await startSession();

    mockAuthentication(userId);

    const response = await request(app).get(endpoint).set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        sessions: [
          {
            id: owned.sessionId,
          },
        ],
        pagination: {
          total: 1,
        },
      },
    });
  });
});

// GET /api/v1/interviews/active

describe('GET /api/v1/interviews/active', () => {
  it('returns an empty array when no active sessions exist', async () => {
    const response = await request(app)
      .get(`${endpoint}/active`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toEqual({
      success: true,
      data: [],
    });
  });

  it('returns only active session summaries', async () => {
    const active = await startSession();
    const abandoned = await startSession();
    const completed = await startSession(1);

    const abandonResponse = await request(app)
      .post(`${endpoint}/${abandoned.sessionId}/abandon`)
      .set('Authorization', authorization);

    expect(abandonResponse.status).toBe(200);

    const skipResponse = await skipQuestion(completed.sessionId, completed.questionId);

    expect(skipResponse.status).toBe(200);

    const completeResponse = await completeSession(completed.sessionId);

    expect(completeResponse.status).toBe(200);

    const response = await request(app)
      .get(`${endpoint}/active`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: [
        {
          id: active.sessionId,
          status: 'in_progress',
        },
      ],
    });

    expect(JSON.stringify(response.body)).not.toContain('"questions"');
  });

  it('respects the requested active session limit', async () => {
    await startSession();
    await startSession();

    const response = await request(app)
      .get(`${endpoint}/active`)
      .query({
        limit: '1',
      })
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    const schema = z.object({
      success: z.literal(true),
      data: z.array(z.unknown()),
    });

    const { data } = schema.parse(response.body);

    expect(data).toHaveLength(1);
  });
});

// GET /api/v1/interviews/:id

describe('GET /api/v1/interviews/:id', () => {
  it('retrieves an owned interview session', async () => {
    const { sessionId, questionId } = await startSession();

    const response = await request(app)
      .get(`${endpoint}/${sessionId}`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        id: sessionId,
        status: 'in_progress',
        questions: [
          {
            id: questionId,
            status: 'pending',
          },
        ],
      },
    });

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });

  it('resumes a session after its current question was answered', async () => {
    const { sessionId, questionId } = await startSession();

    const answerResponse = await answerQuestion(sessionId, questionId);

    expect(answerResponse.status).toBe(200);

    const response = await request(app)
      .get(`${endpoint}/${sessionId}`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        id: sessionId,
        status: 'in_progress',
        currentQuestionIndex: 0,
        questions: [
          {
            id: questionId,
            status: 'answered',
            candidateAnswer,
            evaluation,
          },
        ],
        progress: {
          answeredQuestions: 1,
          remainingQuestions: 1,
          percentage: 50,
        },
      },
    });

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);
  });

  it('returns not found for a nonexistent session', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const response = await request(app)
      .get(`${endpoint}/${missingId}`)
      .set('Authorization', authorization);

    expect(response.status).toBe(404);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_SESSION_NOT_FOUND',
      },
    });
  });
});

// POST /api/v1/interviews/:id/answers

describe('POST /api/v1/interviews/:id/answers', () => {
  it('evaluates and persists a candidate answer', async () => {
    const { sessionId, questionId } = await startSession();

    const response = await answerQuestion(sessionId, questionId);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        questions: [
          {
            id: questionId,
            status: 'answered',
            candidateAnswer,
            expectedAnswer: firstQuestion.expectedAnswer,
            keyPoints: firstQuestion.keyPoints,
            evaluation,
          },
        ],
        progress: {
          answeredQuestions: 1,
          resolvedQuestions: 1,
          percentage: 50,
        },
      },
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions[0]?.status).toBe('answered');

    expect(stored?.questions[0]?.candidateAnswer).toBe(candidateAnswer);

    expect(stored?.questions[0]?.evaluation?.score).toBe(8);

    expect(stored?.questions[0]?.answeredAt).toBeInstanceOf(Date);

    expect(stored?.questions[0]?.evaluationMetadata).toBeDefined();

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledExactlyOnceWith({
      technology: config.technology,
      experienceYears: config.experienceYears,
      difficulty: config.difficulty,
      interviewType: config.interviewType,
      question: firstQuestion.question,
      expectedAnswer: firstQuestion.expectedAnswer,
      keyPoints: firstQuestion.keyPoints,
      candidateAnswer,
    });

    expect(JSON.stringify(response.body)).not.toContain('"evaluationMetadata"');
  });

  it('rejects repeated answer submission without another AI call', async () => {
    const { sessionId, questionId } = await startSession();

    const firstResponse = await answerQuestion(sessionId, questionId);

    expect(firstResponse.status).toBe(200);

    const secondResponse = await answerQuestion(sessionId, questionId);

    expect(secondResponse.status).toBe(409);

    expect(secondResponse.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_QUESTION_ALREADY_RESOLVED',
      },
    });

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);
  });
});

// POST /api/v1/interviews/:id/skip

describe('POST /api/v1/interviews/:id/skip', () => {
  it('skips a question without calling AI evaluation', async () => {
    const { sessionId, questionId } = await startSession();

    const response = await skipQuestion(sessionId, questionId);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        questions: [
          {
            id: questionId,
            status: 'skipped',
            expectedAnswer: firstQuestion.expectedAnswer,
          },
        ],
        progress: {
          answeredQuestions: 0,
          skippedQuestions: 1,
          resolvedQuestions: 1,
          percentage: 50,
        },
      },
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions[0]?.status).toBe('skipped');

    expect(stored?.questions[0]?.skippedAt).toBeInstanceOf(Date);

    expect(stored?.questions[0]?.evaluation).toBeUndefined();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it('rejects skipping an already resolved question', async () => {
    const { sessionId, questionId } = await startSession();

    const firstResponse = await skipQuestion(sessionId, questionId);

    expect(firstResponse.status).toBe(200);

    const secondResponse = await skipQuestion(sessionId, questionId);

    expect(secondResponse.status).toBe(409);

    expect(secondResponse.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_QUESTION_ALREADY_RESOLVED',
      },
    });

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });
});

// POST /api/v1/interviews/:id/next-question

describe('POST /api/v1/interviews/:id/next-question', () => {
  it('generates and persists the next question after answering', async () => {
    const { sessionId, questionId } = await startSession();

    const answerResponse = await answerQuestion(sessionId, questionId);

    expect(answerResponse.status).toBe(200);

    mocks.generateAdaptiveInterviewQuestion.mockResolvedValue({
      ...providerMetadata,
      data: secondQuestion,
    });

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/next-question`)
      .set('Authorization', authorization)
      .send({
        previousQuestionId: questionId,
      });

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        currentQuestionIndex: 1,
        questions: [
          {
            id: questionId,
            status: 'answered',
          },
          {
            questionNumber: 2,
            question: secondQuestion.question,
            status: 'pending',
          },
        ],
        progress: {
          generatedQuestions: 2,
          answeredQuestions: 1,
          percentage: 50,
        },
      },
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions).toHaveLength(2);
    expect(stored?.currentQuestionIndex).toBe(1);

    expect(stored?.questions[1]?.expectedAnswer).toBe(secondQuestion.expectedAnswer);

    expect(JSON.stringify(response.body)).not.toContain(secondQuestion.expectedAnswer);

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);

    expect(mocks.generateAdaptiveInterviewQuestion.mock.calls).toMatchObject([
      [
        {
          technology: config.technology,
          experienceYears: config.experienceYears,
          difficulty: config.difficulty,
          interviewType: config.interviewType,
          previousQuestions: [firstQuestion.question],
          previousQuestion: firstQuestion.question,
          previousScore: evaluation.score,
          weakTopics: [],
        },
      ],
    ]);
  });

  it('generates the next question after skipping', async () => {
    const { sessionId, questionId } = await startSession();

    const skipResponse = await skipQuestion(sessionId, questionId);

    expect(skipResponse.status).toBe(200);

    mocks.generateInterviewQuestion.mockResolvedValue({
      ...providerMetadata,
      data: secondQuestion,
    });

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/next-question`)
      .set('Authorization', authorization)
      .send({
        previousQuestionId: questionId,
      });

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        currentQuestionIndex: 1,
        questions: [
          {
            status: 'skipped',
          },
          {
            status: 'pending',
          },
        ],
      },
    });

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(2);
    expect(mocks.generateInterviewQuestion).toHaveBeenLastCalledWith({
      technology: config.technology,
      experienceYears: config.experienceYears,
      difficulty: config.difficulty,
      interviewType: config.interviewType,
      previousQuestions: [firstQuestion.question],
    });
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it('retains weak-topic context after a question is skipped', async () => {
    const { sessionId, questionId } = await startSession(3);

    mocks.evaluateInterviewAnswer.mockResolvedValue({
      ...providerMetadata,
      data: {
        ...evaluation,
        score: 3,
      },
    });

    const answered = await answerQuestion(sessionId, questionId);
    expect(answered.status).toBe(200);

    const nextResponse = await request(app)
      .post(`${endpoint}/${sessionId}/next-question`)
      .set('Authorization', authorization)
      .send({ previousQuestionId: questionId });

    expect(nextResponse.status).toBe(200);

    const secondQuestionId = getCurrentQuestionId(nextResponse.body);
    const skipped = await skipQuestion(sessionId, secondQuestionId);
    expect(skipped.status).toBe(200);

    const thirdQuestion: InterviewQuestion = {
      ...secondQuestion,
      question: 'How do dependency changes affect React effects?',
      expectedAnswer: 'React reruns an effect when its dependencies change.',
      keyPoints: ['Dependency comparison', 'Effect execution'],
    };

    mocks.generateAdaptiveInterviewQuestion.mockResolvedValue({
      ...providerMetadata,
      data: thirdQuestion,
    });

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/next-question`)
      .set('Authorization', authorization)
      .send({ previousQuestionId: secondQuestionId });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      data: {
        currentQuestionIndex: 2,
        questions: [
          { id: questionId, status: 'answered' },
          { id: secondQuestionId, status: 'skipped' },
          { question: thirdQuestion.question, status: 'pending' },
        ],
      },
    });

    expect(response.text).not.toContain(thirdQuestion.expectedAnswer);

    expect(mocks.generateAdaptiveInterviewQuestion).toHaveBeenCalledTimes(2);
    expect(mocks.generateAdaptiveInterviewQuestion.mock.lastCall).toMatchObject([
      {
        technology: config.technology,
        experienceYears: config.experienceYears,
        difficulty: config.difficulty,
        interviewType: config.interviewType,
        previousQuestions: [firstQuestion.question, secondQuestion.question],
        previousQuestion: firstQuestion.question,
        previousScore: 3,
        weakTopics: [firstQuestion.topic],
        focusTopic: firstQuestion.topic,
      },
    ]);
    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.questions).toHaveLength(3);
    expect(stored?.currentQuestionIndex).toBe(2);
    expect(stored?.questions[2]?.question).toBe(thirdQuestion.question);
  });

  it('rejects generation while the current question is pending', async () => {
    const { sessionId, questionId } = await startSession();

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/next-question`)
      .set('Authorization', authorization)
      .send({
        previousQuestionId: questionId,
      });

    expect(response.status).toBe(409);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_CURRENT_QUESTION_PENDING',
      },
    });

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it('rejects generation after reaching the question limit', async () => {
    const { sessionId, questionId } = await startSession(1);

    const skipResponse = await skipQuestion(sessionId, questionId);

    expect(skipResponse.status).toBe(200);

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/next-question`)
      .set('Authorization', authorization)
      .send({
        previousQuestionId: questionId,
      });

    expect(response.status).toBe(409);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_QUESTION_LIMIT_REACHED',
      },
    });

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });
});

// POST /api/v1/interviews/:id/complete

describe('POST /api/v1/interviews/:id/complete', () => {
  it('completes a fully resolved interview', async () => {
    const { sessionId, questionId } = await startSession(1);

    const answerResponse = await answerQuestion(sessionId, questionId);

    expect(answerResponse.status).toBe(200);

    const response = await completeSession(sessionId);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        status: 'completed',
        reportAvailable: false,
        progress: {
          totalQuestions: 1,
          answeredQuestions: 1,
          remainingQuestions: 0,
          percentage: 100,
        },
      },
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.status).toBe('completed');
    expect(stored?.completedAt).toBeInstanceOf(Date);
    expect(stored?.report).toBeUndefined();

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);
  });

  it('rejects completion before all questions are generated', async () => {
    const { sessionId, questionId } = await startSession(2);

    const skipResponse = await skipQuestion(sessionId, questionId);

    expect(skipResponse.status).toBe(200);

    const response = await completeSession(sessionId);

    expect(response.status).toBe(409);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_QUESTIONS_INCOMPLETE',
      },
    });
  });

  it('rejects completion while a question is pending', async () => {
    const { sessionId } = await startSession(1);

    const response = await completeSession(sessionId);

    expect(response.status).toBe(409);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_PENDING_QUESTIONS',
      },
    });
  });
});

// POST /api/v1/interviews/:id/abandon

describe('POST /api/v1/interviews/:id/abandon', () => {
  it('abandons an active interview', async () => {
    const { sessionId } = await startSession();

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/abandon`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        id: sessionId,
        status: 'abandoned',
      },
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.status).toBe('abandoned');
    expect(stored?.completedAt).toBeUndefined();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it('rejects abandoning a completed interview', async () => {
    const { sessionId, questionId } = await startSession(1);

    const skipResponse = await skipQuestion(sessionId, questionId);

    expect(skipResponse.status).toBe(200);

    const completeResponse = await completeSession(sessionId);

    expect(completeResponse.status).toBe(200);

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/abandon`)
      .set('Authorization', authorization);

    expect(response.status).toBe(409);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_SESSION_NOT_ACTIVE',
      },
    });
  });
});

// GET /api/v1/interviews/:id/report

describe('GET /api/v1/interviews/:id/report', () => {
  it('returns an existing persisted report', async () => {
    const { sessionId, questionId } = await startSession(1);

    const answerResponse = await answerQuestion(sessionId, questionId);

    expect(answerResponse.status).toBe(200);

    const completeResponse = await completeSession(sessionId);

    expect(completeResponse.status).toBe(200);

    const generatedAt = new Date();

    const report: InterviewReportDocument = {
      totalQuestions: 1,
      answeredQuestions: 1,
      skippedQuestions: 0,
      earnedScore: 8,
      maximumScore: 10,
      overallScore: 80,
      topicPerformance: [
        {
          topic: firstQuestion.topic,
          totalQuestions: 1,
          answeredQuestions: 1,
          skippedQuestions: 0,
          earnedScore: 8,
          maximumScore: 10,
          percentage: 80,
        },
      ],
      summary: 'Good understanding of React hooks.',
      strengths: ['React fundamentals'],
      weaknesses: ['Effect cleanup'],
      recommendations: ['Practice cleanup functions.'],
      generationMetadata: {
        ...providerMetadata,
        promptVersion: '1.0.0',
        durationMs: 100,
        generatedAt,
      },
      generatedAt,
    };

    // Seed an existing report through the real repository to verify read-only retrieval.

    await saveInterviewReport({
      userId,
      sessionId,
      report,
    });

    const response = await request(app)
      .get(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        totalQuestions: 1,
        answeredQuestions: 1,
        skippedQuestions: 0,
        earnedScore: 8,
        maximumScore: 10,
        overallScore: 80,
        topicPerformance: report.topicPerformance,
        summary: report.summary,
        strengths: report.strengths,
        weaknesses: report.weaknesses,
        recommendations: report.recommendations,
        generatedAt: generatedAt.toISOString(),
      },
    });

    expect(JSON.stringify(response.body)).not.toContain('"generationMetadata"');

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();
  });

  it('returns not found when a completed session has no report', async () => {
    const { sessionId, questionId } = await startSession(1);

    const skipResponse = await skipQuestion(sessionId, questionId);

    expect(skipResponse.status).toBe(200);

    const completeResponse = await completeSession(sessionId);

    expect(completeResponse.status).toBe(200);

    const response = await request(app)
      .get(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(response.status).toBe(404);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_REPORT_NOT_AVAILABLE',
      },
    });
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();
  });

  it('rejects report retrieval for an active session', async () => {
    const { sessionId } = await startSession();

    const response = await request(app)
      .get(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(response.status).toBe(409);

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'INTERVIEW_SESSION_NOT_COMPLETED',
      },
    });
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();
  });
});

// Complete interview lifecycle

describe('Complete interview API lifecycle', () => {
  it('starts, answers, resumes, generates, skips and completes an interview', async () => {
    const { sessionId, questionId } = await startSession(2);

    const answerResponse = await answerQuestion(sessionId, questionId);

    expect(answerResponse.status).toBe(200);

    const resumeResponse = await request(app)
      .get(`${endpoint}/${sessionId}`)
      .set('Authorization', authorization);

    expect(resumeResponse.status).toBe(200);

    expect(resumeResponse.body).toMatchObject({
      success: true,
      data: {
        status: 'in_progress',
        progress: {
          answeredQuestions: 1,
          percentage: 50,
        },
      },
    });

    mocks.generateAdaptiveInterviewQuestion.mockResolvedValue({
      ...providerMetadata,
      data: secondQuestion,
    });

    const nextResponse = await request(app)
      .post(`${endpoint}/${sessionId}/next-question`)
      .set('Authorization', authorization)
      .send({
        previousQuestionId: questionId,
      });

    expect(nextResponse.status).toBe(200);

    const secondQuestionId = getCurrentQuestionId(nextResponse.body);

    expect(secondQuestionId).not.toBe(questionId);

    const skipResponse = await skipQuestion(sessionId, secondQuestionId);

    expect(skipResponse.status).toBe(200);

    const completeResponse = await completeSession(sessionId);

    expect(completeResponse.status).toBe(200);

    expect(completeResponse.body).toMatchObject({
      success: true,
      data: {
        id: sessionId,
        status: 'completed',
        reportAvailable: false,
        progress: {
          totalQuestions: 2,
          generatedQuestions: 2,
          answeredQuestions: 1,
          skippedQuestions: 1,
          resolvedQuestions: 2,
          remainingQuestions: 0,
          percentage: 100,
        },
        questions: [
          {
            id: questionId,
            status: 'answered',
            evaluation: {
              score: 8,
            },
          },
          {
            id: secondQuestionId,
            status: 'skipped',
          },
        ],
      },
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.status).toBe('completed');
    expect(stored?.questions).toHaveLength(2);
    expect(stored?.completedAt).toBeInstanceOf(Date);

    const historyResponse = await request(app)
      .get(endpoint)
      .query({
        status: 'completed',
      })
      .set('Authorization', authorization);

    expect(historyResponse.status).toBe(200);

    expect(historyResponse.body).toMatchObject({
      success: true,
      data: {
        sessions: [
          {
            id: sessionId,
            status: 'completed',
          },
        ],
        pagination: {
          total: 1,
        },
      },
    });

    const activeResponse = await request(app)
      .get(`${endpoint}/active`)
      .set('Authorization', authorization);

    expect(activeResponse.status).toBe(200);

    expect(activeResponse.body).toEqual({
      success: true,
      data: [],
    });

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateAdaptiveInterviewQuestion).toHaveBeenCalledTimes(1);

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);

    expect(await InterviewSessionModel.countDocuments({})).toBe(1);
  });
});

// POST /api/v1/interviews/:id/report

describe('POST /api/v1/interviews/:id/report', () => {
  it('generates a report from stored evaluations, persists it and exposes a secure DTO', async () => {
    const { sessionId, questionId } = await startSession(1);

    expect((await answerQuestion(sessionId, questionId)).status).toBe(200);
    expect((await completeSession(sessionId)).status).toBe(200);
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

    mocks.generateInterviewReport.mockResolvedValue({
      ...providerMetadata,
      data: { ...reportContent, overallScore: 100, earnedScore: 999 },
    });

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');

    expect(response.body).toMatchObject({
      success: true,
      data: {
        ...reportContent,
        totalQuestions: 1,
        answeredQuestions: 1,
        skippedQuestions: 0,
        earnedScore: 8,
        maximumScore: 10,
        overallScore: 80,
        topicPerformance: [
          {
            topic: firstQuestion.topic,
            totalQuestions: 1,
            answeredQuestions: 1,
            skippedQuestions: 0,
            earnedScore: 8,
            maximumScore: 10,
            percentage: 80,
          },
        ],
      },
    });

    expect(response.text).not.toContain('generationMetadata');
    expect(response.text).not.toContain(providerMetadata.model);
    expect(response.text).not.toContain('userId');

    expect(mocks.generateInterviewReport).toHaveBeenCalledExactlyOnceWith({
      technology: config.technology,
      experienceYears: config.experienceYears,
      difficulty: config.difficulty,
      interviewType: config.interviewType,
      totalQuestions: 1,
      answeredQuestions: 1,
      skippedQuestions: 0,
      overallScore: 80,
      evaluations: [
        {
          topic: firstQuestion.topic,
          score: evaluation.score,
          feedback: evaluation.feedback,
        },
      ],
    });

    const stored = await findInterviewSessionById(userId, sessionId);

    expect(stored?.status).toBe('completed');
    expect(stored?.report?.overallScore).toBe(80);
    expect(stored?.report?.generationMetadata.model).toBe(providerMetadata.model);
    expect(stored?.report?.generatedAt).toBeInstanceOf(Date);

    const retrieved = await request(app)
      .get(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(retrieved.status).toBe(200);
    expect(retrieved.body).toEqual(response.body);
    expect(mocks.generateInterviewReport).toHaveBeenCalledTimes(1);

    const session = await request(app)
      .get(`${endpoint}/${sessionId}`)
      .set('Authorization', authorization);

    expect(session.status).toBe(200);
    expect(session.body).toMatchObject({
      success: true,
      data: { status: 'completed', reportAvailable: true },
    });
  });

  it('includes skipped questions in deterministic overall and topic scores', async () => {
    const { sessionId, questionId } = await startSession(2);

    expect((await answerQuestion(sessionId, questionId)).status).toBe(200);

    const next = await request(app)
      .post(`${endpoint}/${sessionId}/next-question`)
      .set('Authorization', authorization)
      .send({ previousQuestionId: questionId });

    expect(next.status).toBe(200);

    const secondQuestionId = getCurrentQuestionId(next.body);

    expect((await skipQuestion(sessionId, secondQuestionId)).status).toBe(200);
    expect((await completeSession(sessionId)).status).toBe(200);

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization)
      .send({});

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      data: {
        totalQuestions: 2,
        answeredQuestions: 1,
        skippedQuestions: 1,
        earnedScore: 8,
        maximumScore: 20,
        overallScore: 40,
        topicPerformance: [
          {
            topic: firstQuestion.topic,
            totalQuestions: 2,
            answeredQuestions: 1,
            skippedQuestions: 1,
            earnedScore: 8,
            maximumScore: 20,
            percentage: 40,
          },
        ],
      },
    });

    expect(mocks.generateInterviewReport.mock.calls).toMatchObject([
      [
        {
          totalQuestions: 2,
          answeredQuestions: 1,
          skippedQuestions: 1,
          overallScore: 40,
          evaluations: [
            { topic: firstQuestion.topic, score: evaluation.score, feedback: evaluation.feedback },
          ],
        },
      ],
    ]);

    const stored = await findInterviewSessionById(userId, sessionId);
    expect(stored?.report?.overallScore).toBe(40);
  });

  it('generates a zero-score report for an all-skipped completed interview', async () => {
    const { sessionId, questionId } = await startSession(1);

    expect((await skipQuestion(sessionId, questionId)).status).toBe(200);
    expect((await completeSession(sessionId)).status).toBe(200);

    mocks.generateInterviewReport.mockResolvedValue({
      ...providerMetadata,
      data: {
        summary: 'No questions were answered.',
        strengths: [],
        weaknesses: ['No technical knowledge could be assessed.'],
        recommendations: ['Attempt the interview questions.'],
      },
    });

    const response = await request(app)
      .post(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      data: {
        totalQuestions: 1,
        answeredQuestions: 0,
        skippedQuestions: 1,
        earnedScore: 0,
        maximumScore: 10,
        overallScore: 0,
        strengths: [],
      },
    });

    expect(mocks.generateInterviewReport.mock.calls).toMatchObject([
      [{ overallScore: 0, answeredQuestions: 0, skippedQuestions: 1, evaluations: [] }],
    ]);

    const stored = await findInterviewSessionById(userId, sessionId);
    expect(stored?.report?.overallScore).toBe(0);
  });

  it('returns an unchanged saved report on repeated POST without another provider call', async () => {
    const { sessionId, questionId } = await startSession(1);

    expect((await answerQuestion(sessionId, questionId)).status).toBe(200);
    expect((await completeSession(sessionId)).status).toBe(200);

    const first = await request(app)
      .post(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(first.status).toBe(200);

    mocks.generateInterviewReport.mockRejectedValue(new Error('Provider should not be called'));

    const repeated = await request(app)
      .post(`${endpoint}/${sessionId}/report`)
      .set('Authorization', authorization);

    expect(repeated.status).toBe(200);
    expect(repeated.body).toEqual(first.body);
    expect(mocks.generateInterviewReport).toHaveBeenCalledTimes(1);

    const stored = await findInterviewSessionById(userId, sessionId);
    expect(stored?.report?.summary).toBe(reportContent.summary);
  });

  it.each(['in_progress', 'abandoned'] as const)(
    'rejects report generation for %s sessions',
    async (status) => {
      const { sessionId } = await startSession();

      if (status === 'abandoned') {
        const abandoned = await request(app)
          .post(`${endpoint}/${sessionId}/abandon`)
          .set('Authorization', authorization);

        expect(abandoned.status).toBe(200);
      }

      const response = await request(app)
        .post(`${endpoint}/${sessionId}/report`)
        .set('Authorization', authorization);

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        success: false,
        error: { code: 'INTERVIEW_SESSION_NOT_COMPLETED' },
      });

      expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

      const stored = await findInterviewSessionById(userId, sessionId);
      expect(stored?.report).toBeUndefined();
    },
  );

  it('returns not found without generation for a missing session', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const response = await request(app)
      .post(`${endpoint}/${missingId}/report`)
      .set('Authorization', authorization);

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'INTERVIEW_SESSION_NOT_FOUND' },
    });
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();
  });
});

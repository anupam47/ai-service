import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError } from '../../src/shared/errors/app-error.js';

import {
  startInterview,
  getInterview,
  getInterviewHistory,
  getActiveInterviews,
  submitInterviewAnswer,
  skipInterviewQuestion,
  generateNextInterviewQuestion,
  completeInterview,
  abandonInterview,
  getInterviewReport,
  generateInterviewReport,
} from '../../src/modules/interview/interview.service.js';

import { InterviewSessionModel } from '../../src/modules/interview/interview.model.js';

import { INTERVIEW_PROMPT_VERSION } from '../../src/modules/interview/interview.prompts.js';

import type {
  InterviewQuestion,
  InterviewEvaluation,
} from '../../src/modules/interview/interview.schema.js';

import type {
  InterviewConfig,
  InterviewAIMetadata,
  InterviewQuestionDocument,
  InterviewReportDocument,
  InterviewSession,
} from '../../src/modules/interview/interview.types.js';

import type { InterviewSessionDocument } from '../../src/modules/interview/interview.repository.js';

const mocks = vi.hoisted(() => ({
  generateInterviewQuestion: vi.fn(),
  generateAdaptiveInterviewQuestion: vi.fn(),
  generateInterviewReport: vi.fn(),
  evaluateInterviewAnswer: vi.fn(),
  createInterviewSession: vi.fn(),
  findInterviewSessionById: vi.fn(),
  findInterviewSessions: vi.fn(),
  findActiveInterviewSessions: vi.fn(),
  saveInterviewAnswer: vi.fn(),
  skipInterviewQuestion: vi.fn(),
  appendInterviewQuestion: vi.fn(),
  completeInterviewSession: vi.fn(),
  abandonInterviewSession: vi.fn(),
  saveInterviewReport: vi.fn(),
}));

vi.mock('../../src/modules/interview/interview.generation.js', () => ({
  generateInterviewQuestion: mocks.generateInterviewQuestion,
  generateAdaptiveInterviewQuestion: mocks.generateAdaptiveInterviewQuestion,
  generateInterviewReport: mocks.generateInterviewReport,
  evaluateInterviewAnswer: mocks.evaluateInterviewAnswer,
}));

vi.mock('../../src/modules/interview/interview.repository.js', () => ({
  createInterviewSession: mocks.createInterviewSession,
  findInterviewSessionById: mocks.findInterviewSessionById,
  findInterviewSessions: mocks.findInterviewSessions,
  findActiveInterviewSessions: mocks.findActiveInterviewSessions,
  saveInterviewAnswer: mocks.saveInterviewAnswer,
  skipInterviewQuestion: mocks.skipInterviewQuestion,
  appendInterviewQuestion: mocks.appendInterviewQuestion,
  completeInterviewSession: mocks.completeInterviewSession,
  abandonInterviewSession: mocks.abandonInterviewSession,
  saveInterviewReport: mocks.saveInterviewReport,
}));

// Test fixtures

const userId = '507f1f77bcf86cd799439011';
const sessionId = '507f1f77bcf86cd799439012';
const questionId = '507f1f77bcf86cd799439013';
const nextQuestionId = '507f1f77bcf86cd799439014';
const otherQuestionId = '507f1f77bcf86cd799439015';

const startedAt = new Date('2026-01-01T10:00:00.000Z');
const generatedAt = new Date('2026-01-01T10:01:00.000Z');
const answeredAt = new Date('2026-01-01T10:02:00.000Z');
const completedAt = new Date('2026-01-01T10:03:00.000Z');
const reportGeneratedAt = new Date('2026-01-01T10:04:00.000Z');

const context = {
  technology: 'React',
  experienceYears: 3,
  difficulty: 'intermediate',
  interviewType: 'technical',
} as const;

const config: InterviewConfig = {
  ...context,
  totalQuestions: 5,
};

const validQuestion: InterviewQuestion = {
  question: 'Explain the purpose of React useEffect.',
  topic: 'React hooks',
  difficulty: 'intermediate',
  expectedAnswer: 'useEffect synchronizes external systems.',
  keyPoints: ['External synchronization', 'Dependency array'],
  maxScore: 10,
};

const nextQuestion: InterviewQuestion = {
  question: 'Explain cleanup functions in React useEffect.',
  topic: 'React hooks',
  difficulty: 'intermediate',
  expectedAnswer: 'Cleanup releases resources and subscriptions.',
  keyPoints: ['Resource cleanup', 'Effect lifecycle'],
  maxScore: 10,
};

const validEvaluation: InterviewEvaluation = {
  score: 8,
  feedback: 'Good understanding of React hooks.',
  strengths: ['External synchronization'],
  missingKeyPoints: ['Cleanup function'],
  improvedAnswer: 'useEffect supports synchronization and cleanup.',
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

const sessionInput = {
  userId,
  sessionId,
};

const startInput = {
  userId,
  config,
};

const answerInput = {
  ...sessionInput,
  questionId,
  candidateAnswer: 'useEffect handles side effects.',
};

const skipInput = {
  ...sessionInput,
  questionId,
};

const nextInput = {
  ...sessionInput,
  previousQuestionId: questionId,
};

function createMetadata(): InterviewAIMetadata {
  return {
    ...providerMetadata,
    promptVersion: INTERVIEW_PROMPT_VERSION,
    durationMs: 100,
    generatedAt,
  };
}

function createPendingQuestion(): InterviewQuestionDocument {
  return {
    ...validQuestion,
    keyPoints: [...validQuestion.keyPoints],
    _id: new Types.ObjectId(questionId),
    questionNumber: 1,
    status: 'pending',
    generationMetadata: createMetadata(),
    generatedAt,
  };
}

function createAnsweredQuestion(): InterviewQuestionDocument {
  return {
    ...createPendingQuestion(),
    status: 'answered',
    candidateAnswer: answerInput.candidateAnswer,
    evaluation: {
      ...validEvaluation,
      strengths: [...validEvaluation.strengths],
      missingKeyPoints: [...validEvaluation.missingKeyPoints],
    },
    evaluationMetadata: createMetadata(),
    answeredAt,
  };
}

function createSkippedQuestion(): InterviewQuestionDocument {
  return {
    ...createPendingQuestion(),
    status: 'skipped',
    skippedAt: answeredAt,
  };
}

function createSession(overrides: Partial<InterviewSession> = {}): InterviewSessionDocument {
  const session: InterviewSession = {
    _id: new Types.ObjectId(sessionId),
    userId: new Types.ObjectId(userId),
    config: { ...config },
    status: 'in_progress',
    currentQuestionIndex: 0,
    questions: [createPendingQuestion()],
    schemaVersion: 1,
    startedAt,
    createdAt: startedAt,
    updatedAt: generatedAt,
    ...overrides,
  };

  return InterviewSessionModel.hydrate({
    ...session,
    __v: 0,
  });
}

function createReport(): InterviewReportDocument {
  return {
    totalQuestions: 1,
    answeredQuestions: 1,
    skippedQuestions: 0,
    earnedScore: 8,
    maximumScore: 10,
    overallScore: 80,
    topicPerformance: [
      {
        topic: 'React hooks',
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
    generationMetadata: createMetadata(),
    generatedAt: reportGeneratedAt,
  };
}

function createCompletedSession(): InterviewSessionDocument {
  return createSession({
    config: {
      ...config,
      totalQuestions: 1,
    },
    status: 'completed',
    questions: [createAnsweredQuestion()],
    completedAt,
    updatedAt: completedAt,
  });
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.generateInterviewQuestion.mockResolvedValue({
    ...providerMetadata,
    data: validQuestion,
  });

  mocks.evaluateInterviewAnswer.mockResolvedValue({
    ...providerMetadata,
    data: validEvaluation,
  });

  mocks.findInterviewSessionById.mockResolvedValue(createSession());
});

// Start interview

describe('startInterview', () => {
  beforeEach(() => {
    mocks.createInterviewSession.mockResolvedValue(createSession());
  });

  it('creates an interview session and returns a secure DTO', async () => {
    const result = await startInterview(startInput);

    expect(result.id).toBe(sessionId);
    expect(result.status).toBe('in_progress');
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0]?.status).toBe('pending');
    expect(result.questions[0]).not.toHaveProperty('expectedAnswer');
    expect(result.questions[0]).not.toHaveProperty('keyPoints');
  });

  it('passes only interview context to AI generation', async () => {
    await startInterview(startInput);

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledExactlyOnceWith(context);
  });

  it('persists the first question and generation metadata', async () => {
    await startInterview(startInput);

    expect(mocks.createInterviewSession).toHaveBeenCalledExactlyOnceWith({
      userId,
      config,
      startedAt: expect.any(Date) as unknown,
      firstQuestion: {
        ...validQuestion,
        generatedAt: expect.any(Date) as unknown,
        generationMetadata: {
          ...providerMetadata,
          promptVersion: INTERVIEW_PROMPT_VERSION,
          durationMs: expect.any(Number) as unknown,
          generatedAt: expect.any(Date) as unknown,
        },
      },
    });
  });

  it('does not create a session when AI generation fails', async () => {
    const error = new AppError('GEMINI_TIMEOUT', 504, 'AI generation timed out');

    mocks.generateInterviewQuestion.mockRejectedValue(error);

    await expect(startInterview(startInput)).rejects.toBe(error);

    expect(mocks.createInterviewSession).not.toHaveBeenCalled();

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);
  });

  it('propagates repository failures without retrying generation', async () => {
    const error = new Error('Database unavailable');

    mocks.createInterviewSession.mockRejectedValue(error);

    await expect(startInterview(startInput)).rejects.toBe(error);

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledTimes(1);

    expect(mocks.createInterviewSession).toHaveBeenCalledTimes(1);
  });
});

// Retrieve interview

describe('getInterview', () => {
  it('retrieves a session using the authenticated owner identifier', async () => {
    const result = await getInterview(sessionInput);

    expect(mocks.findInterviewSessionById).toHaveBeenCalledExactlyOnceWith(userId, sessionId);

    expect(result.id).toBe(sessionId);
    expect(result).not.toHaveProperty('userId');
    expect(result).not.toHaveProperty('schemaVersion');
  });

  it('returns not found when an owned session does not exist', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(null);

    await expect(getInterview(sessionInput)).rejects.toMatchObject({
      code: 'INTERVIEW_SESSION_NOT_FOUND',
      statusCode: 404,
    });
  });

  it('retrieves sessions without calling AI generation', async () => {
    await getInterview(sessionInput);

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });
});

// Interview history

describe('getInterviewHistory', () => {
  it('forwards pagination and status filters', async () => {
    const input = {
      userId,
      page: 2,
      limit: 10,
      status: 'completed',
    } as const;

    const pagination = {
      page: 2,
      limit: 10,
      total: 11,
      totalPages: 2,
      hasNextPage: false,
      hasPreviousPage: true,
    };

    mocks.findInterviewSessions.mockResolvedValue({
      sessions: [createCompletedSession()],
      pagination,
    });

    const result = await getInterviewHistory(input);

    expect(mocks.findInterviewSessions).toHaveBeenCalledExactlyOnceWith(input);

    expect(result.pagination).toEqual(pagination);
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]?.status).toBe('completed');
    expect(result.sessions[0]).not.toHaveProperty('questions');
    expect(result.sessions[0]).not.toHaveProperty('report');
  });

  it('returns empty history correctly', async () => {
    mocks.findInterviewSessions.mockResolvedValue({
      sessions: [],
      pagination: {
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    const result = await getInterviewHistory({ userId });

    expect(result.sessions).toEqual([]);
    expect(result.pagination.total).toBe(0);
  });
});

// Active interviews

describe('getActiveInterviews', () => {
  it('retrieves active session summaries', async () => {
    mocks.findActiveInterviewSessions.mockResolvedValue([createSession()]);

    const result = await getActiveInterviews({
      userId,
      limit: 5,
    });

    expect(mocks.findActiveInterviewSessions).toHaveBeenCalledExactlyOnceWith(userId, 5);

    expect(result).toHaveLength(1);
    expect(result[0]?.status).toBe('in_progress');
    expect(result[0]).not.toHaveProperty('questions');
  });

  it('supports the repository default limit', async () => {
    mocks.findActiveInterviewSessions.mockResolvedValue([]);

    const result = await getActiveInterviews({ userId });

    expect(mocks.findActiveInterviewSessions).toHaveBeenCalledExactlyOnceWith(userId, undefined);

    expect(result).toEqual([]);
  });
});

// Submit answer

describe('submitInterviewAnswer', () => {
  beforeEach(() => {
    mocks.saveInterviewAnswer.mockResolvedValue(
      createSession({
        questions: [createAnsweredQuestion()],
      }),
    );
  });

  it('evaluates an answer using trusted question data', async () => {
    await submitInterviewAnswer(answerInput);

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledExactlyOnceWith({
      ...context,
      question: validQuestion.question,
      expectedAnswer: validQuestion.expectedAnswer,
      keyPoints: validQuestion.keyPoints,
      candidateAnswer: answerInput.candidateAnswer,
    });
  });

  it('normalizes candidate answer whitespace', async () => {
    await submitInterviewAnswer({
      ...answerInput,
      candidateAnswer: `  ${answerInput.candidateAnswer}  `,
    });

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledExactlyOnceWith({
      ...context,
      question: validQuestion.question,
      expectedAnswer: validQuestion.expectedAnswer,
      keyPoints: validQuestion.keyPoints,
      candidateAnswer: answerInput.candidateAnswer,
    });
  });

  it('persists evaluation and generation metadata', async () => {
    await submitInterviewAnswer(answerInput);

    expect(mocks.saveInterviewAnswer).toHaveBeenCalledExactlyOnceWith({
      ...answerInput,
      evaluation: validEvaluation,
      answeredAt: expect.any(Date) as unknown,
      evaluationMetadata: {
        ...providerMetadata,
        promptVersion: INTERVIEW_PROMPT_VERSION,
        durationMs: expect.any(Number) as unknown,
        generatedAt: expect.any(Date) as unknown,
      },
    });
  });

  it('returns evaluation and expected answer after submission', async () => {
    const result = await submitInterviewAnswer(answerInput);

    expect(result.questions[0]).toMatchObject({
      status: 'answered',
      candidateAnswer: answerInput.candidateAnswer,
      expectedAnswer: validQuestion.expectedAnswer,
      evaluation: validEvaluation,
    });

    expect(result.questions[0]).not.toHaveProperty('evaluationMetadata');

    expect(result.progress.answeredQuestions).toBe(1);
    expect(result.progress.percentage).toBe(20);
  });

  it.each(['', '   ', '\n\t', 'a'.repeat(10001)])(
    'rejects invalid candidate answer %#',
    async (candidateAnswer) => {
      await expect(
        submitInterviewAnswer({
          ...answerInput,
          candidateAnswer,
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_INVALID_CANDIDATE_ANSWER',
        statusCode: 400,
      });

      expect(mocks.findInterviewSessionById).not.toHaveBeenCalled();

      expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();

      expect(mocks.saveInterviewAnswer).not.toHaveBeenCalled();
    },
  );

  it('rejects a missing owned session before AI evaluation', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(null);

    await expect(submitInterviewAnswer(answerInput)).rejects.toMatchObject({
      code: 'INTERVIEW_SESSION_NOT_FOUND',
      statusCode: 404,
    });

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();

    expect(mocks.saveInterviewAnswer).not.toHaveBeenCalled();
  });

  it.each(['completed', 'abandoned'] as const)(
    'rejects answers for %s sessions',
    async (status) => {
      mocks.findInterviewSessionById.mockResolvedValue(createSession({ status }));

      await expect(submitInterviewAnswer(answerInput)).rejects.toMatchObject({
        code: 'INTERVIEW_SESSION_NOT_ACTIVE',
        statusCode: 409,
      });

      expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
    },
  );

  it('rejects malformed question identifiers', async () => {
    await expect(
      submitInterviewAnswer({
        ...answerInput,
        questionId: 'invalid-id',
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_INVALID_IDENTIFIER',
      statusCode: 400,
    });

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });

  it('rejects answers for non-current questions', async () => {
    await expect(
      submitInterviewAnswer({
        ...answerInput,
        questionId: otherQuestionId,
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_QUESTION_NOT_CURRENT',
      statusCode: 409,
    });

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });

  it('accepts uppercase hexadecimal question identifiers', async () => {
    await submitInterviewAnswer({
      ...answerInput,
      questionId: questionId.toUpperCase(),
    });

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);
  });

  it.each(['answered', 'skipped'] as const)(
    'rejects duplicate submissions for %s questions',
    async (status) => {
      const question = status === 'answered' ? createAnsweredQuestion() : createSkippedQuestion();

      mocks.findInterviewSessionById.mockResolvedValue(
        createSession({
          questions: [question],
        }),
      );

      await expect(submitInterviewAnswer(answerInput)).rejects.toMatchObject({
        code: 'INTERVIEW_QUESTION_ALREADY_RESOLVED',
        statusCode: 409,
      });

      expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();

      expect(mocks.saveInterviewAnswer).not.toHaveBeenCalled();
    },
  );

  it('does not persist an answer when AI evaluation fails', async () => {
    const error = new AppError('GEMINI_QUOTA_EXCEEDED', 429, 'AI quota exceeded');

    mocks.evaluateInterviewAnswer.mockRejectedValue(error);

    await expect(submitInterviewAnswer(answerInput)).rejects.toBe(error);

    expect(mocks.saveInterviewAnswer).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);
  });

  it('propagates concurrent modification errors without retrying AI', async () => {
    const error = new AppError('INTERVIEW_CONCURRENT_MODIFICATION', 409, 'Concurrent modification');

    mocks.saveInterviewAnswer.mockRejectedValue(error);

    await expect(submitInterviewAnswer(answerInput)).rejects.toBe(error);

    expect(mocks.evaluateInterviewAnswer).toHaveBeenCalledTimes(1);

    expect(mocks.saveInterviewAnswer).toHaveBeenCalledTimes(1);
  });
});

// Skip question

describe('skipInterviewQuestion', () => {
  it('skips the question without AI generation', async () => {
    mocks.skipInterviewQuestion.mockResolvedValue(
      createSession({
        questions: [createSkippedQuestion()],
      }),
    );

    const result = await skipInterviewQuestion(skipInput);

    expect(mocks.skipInterviewQuestion).toHaveBeenCalledExactlyOnceWith({
      ...skipInput,
      skippedAt: expect.any(Date) as unknown,
    });

    expect(result.questions[0]?.status).toBe('skipped');
    expect(result.questions[0]?.expectedAnswer).toBe(validQuestion.expectedAnswer);

    expect(result.questions[0]).not.toHaveProperty('evaluation');

    expect(result.progress.skippedQuestions).toBe(1);

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });

  it('propagates repository ownership errors', async () => {
    const error = new AppError('INTERVIEW_SESSION_NOT_FOUND', 404, 'Interview session not found');

    mocks.skipInterviewQuestion.mockRejectedValue(error);

    await expect(skipInterviewQuestion(skipInput)).rejects.toBe(error);

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });
});

// Generate next question

describe('generateNextInterviewQuestion', () => {
  beforeEach(() => {
    mocks.findInterviewSessionById.mockResolvedValue(
      createSession({
        questions: [createAnsweredQuestion()],
      }),
    );

    mocks.generateInterviewQuestion.mockResolvedValue({
      ...providerMetadata,
      data: nextQuestion,
    });

    mocks.generateAdaptiveInterviewQuestion.mockResolvedValue({
      ...providerMetadata,
      data: nextQuestion,
    });

    mocks.appendInterviewQuestion.mockResolvedValue(
      createSession({
        currentQuestionIndex: 1,
        questions: [
          createAnsweredQuestion(),
          {
            ...createPendingQuestion(),
            ...nextQuestion,
            _id: new Types.ObjectId(nextQuestionId),
            questionNumber: 2,
          },
        ],
      }),
    );
  });

  it('uses adaptive generation after an evaluated answer', async () => {
    await generateNextInterviewQuestion(nextInput);

    expect(mocks.generateAdaptiveInterviewQuestion.mock.calls).toMatchObject([
      [
        {
          ...context,
          previousQuestions: [validQuestion.question],
          previousQuestion: validQuestion.question,
          previousScore: 8,
          weakTopics: [],
        },
      ],
    ]);

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
  });

  it.each([0, 2])('focuses adaptive generation on a weak topic at score %i', async (score) => {
    mocks.findInterviewSessionById.mockResolvedValue(
      createSession({
        questions: [
          {
            ...createAnsweredQuestion(),
            evaluation: {
              ...validEvaluation,
              score,
              strengths: score === 0 ? [] : [...validEvaluation.strengths],
            },
          },
        ],
      }),
    );

    await generateNextInterviewQuestion(nextInput);

    expect(mocks.generateAdaptiveInterviewQuestion.mock.calls).toMatchObject([
      [
        {
          ...context,
          previousQuestions: [validQuestion.question],
          previousQuestion: validQuestion.question,
          previousScore: score,
          weakTopics: [validQuestion.topic],
          focusTopic: validQuestion.topic,
        },
      ],
    ]);

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
  });

  it('uses the latest evaluated answer even after a skipped question', async () => {
    const answered = createAnsweredQuestion();
    const skipped: InterviewQuestionDocument = {
      ...createSkippedQuestion(),
      _id: new Types.ObjectId(nextQuestionId),
      questionNumber: 2,
      question: 'Explain how React schedules effects.',
    };

    mocks.findInterviewSessionById.mockResolvedValue(
      createSession({
        currentQuestionIndex: 1,
        questions: [answered, skipped],
      }),
    );

    mocks.appendInterviewQuestion.mockResolvedValue(
      createSession({
        currentQuestionIndex: 2,
        questions: [
          answered,
          skipped,
          {
            ...createPendingQuestion(),
            ...nextQuestion,
            _id: new Types.ObjectId(otherQuestionId),
            questionNumber: 3,
          },
        ],
      }),
    );

    const result = await generateNextInterviewQuestion({
      ...nextInput,
      previousQuestionId: nextQuestionId,
    });

    expect(mocks.generateAdaptiveInterviewQuestion.mock.calls).toMatchObject([
      [
        {
          ...context,
          previousQuestions: [validQuestion.question, skipped.question],
          previousQuestion: validQuestion.question,
          previousScore: 8,
          weakTopics: [],
        },
      ],
    ]);

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(result.currentQuestionIndex).toBe(2);
    expect(result.questions).toHaveLength(3);
  });

  it('persists the next question and generation metadata', async () => {
    await generateNextInterviewQuestion(nextInput);

    expect(mocks.appendInterviewQuestion).toHaveBeenCalledExactlyOnceWith({
      ...nextInput,
      question: {
        ...nextQuestion,
        generatedAt: expect.any(Date) as unknown,
        generationMetadata: {
          ...providerMetadata,
          promptVersion: INTERVIEW_PROMPT_VERSION,
          durationMs: expect.any(Number) as unknown,
          generatedAt: expect.any(Date) as unknown,
        },
      },
    });
  });

  it('returns the next pending question without revealing its answer', async () => {
    const result = await generateNextInterviewQuestion(nextInput);

    expect(result.currentQuestionIndex).toBe(1);
    expect(result.questions).toHaveLength(2);
    expect(result.questions[1]?.id).toBe(nextQuestionId);
    expect(result.questions[1]?.status).toBe('pending');

    expect(result.questions[1]).not.toHaveProperty('expectedAnswer');

    expect(result.questions[1]).not.toHaveProperty('keyPoints');
  });

  it('supports generating a question after skipping', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(
      createSession({
        questions: [createSkippedQuestion()],
      }),
    );

    await generateNextInterviewQuestion(nextInput);

    expect(mocks.generateInterviewQuestion).toHaveBeenCalledExactlyOnceWith({
      ...context,
      previousQuestions: [validQuestion.question],
    });
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it('rejects missing owned sessions before generation', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(null);

    await expect(generateNextInterviewQuestion(nextInput)).rejects.toMatchObject({
      code: 'INTERVIEW_SESSION_NOT_FOUND',
      statusCode: 404,
    });

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it.each(['completed', 'abandoned'] as const)(
    'rejects generation for %s sessions',
    async (status) => {
      mocks.findInterviewSessionById.mockResolvedValue(createSession({ status }));

      await expect(generateNextInterviewQuestion(nextInput)).rejects.toMatchObject({
        code: 'INTERVIEW_SESSION_NOT_ACTIVE',
        statusCode: 409,
      });

      expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
      expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
    },
  );

  it('rejects malformed previous question identifiers', async () => {
    await expect(
      generateNextInterviewQuestion({
        ...nextInput,
        previousQuestionId: 'invalid-id',
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_INVALID_IDENTIFIER',
      statusCode: 400,
    });

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it('rejects non-current previous question identifiers', async () => {
    await expect(
      generateNextInterviewQuestion({
        ...nextInput,
        previousQuestionId: otherQuestionId,
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_QUESTION_NOT_CURRENT',
      statusCode: 409,
    });

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
  });

  it('rejects generation while the current question is pending', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(createSession());

    await expect(generateNextInterviewQuestion(nextInput)).rejects.toMatchObject({
      code: 'INTERVIEW_CURRENT_QUESTION_PENDING',
      statusCode: 409,
    });

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.appendInterviewQuestion).not.toHaveBeenCalled();
  });

  it('rejects generation after reaching the configured limit', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(
      createSession({
        config: {
          ...config,
          totalQuestions: 1,
        },
        questions: [createAnsweredQuestion()],
      }),
    );

    await expect(generateNextInterviewQuestion(nextInput)).rejects.toMatchObject({
      code: 'INTERVIEW_QUESTION_LIMIT_REACHED',
      statusCode: 409,
    });

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.appendInterviewQuestion).not.toHaveBeenCalled();
  });

  it('does not append a question when AI generation fails', async () => {
    const error = new AppError('GEMINI_SERVICE_UNAVAILABLE', 503, 'AI service unavailable');

    mocks.generateAdaptiveInterviewQuestion.mockRejectedValue(error);

    await expect(generateNextInterviewQuestion(nextInput)).rejects.toBe(error);

    expect(mocks.appendInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.generateAdaptiveInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
  });

  it('propagates concurrent append errors without retrying generation', async () => {
    const error = new AppError('INTERVIEW_CONCURRENT_MODIFICATION', 409, 'Concurrent modification');

    mocks.appendInterviewQuestion.mockRejectedValue(error);

    await expect(generateNextInterviewQuestion(nextInput)).rejects.toBe(error);

    expect(mocks.generateAdaptiveInterviewQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();

    expect(mocks.appendInterviewQuestion).toHaveBeenCalledTimes(1);
  });
});

// Complete interview

describe('completeInterview', () => {
  it('completes an interview without generating a report', async () => {
    mocks.completeInterviewSession.mockResolvedValue(createCompletedSession());

    const result = await completeInterview(sessionInput);

    expect(mocks.completeInterviewSession).toHaveBeenCalledExactlyOnceWith({
      ...sessionInput,
      completedAt: expect.any(Date) as unknown,
    });

    expect(result.status).toBe('completed');
    expect(result.progress.percentage).toBe(100);
    expect(result.reportAvailable).toBe(false);
    expect(result).not.toHaveProperty('report');

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });

  it.each([
    'INTERVIEW_QUESTIONS_INCOMPLETE',
    'INTERVIEW_PENDING_QUESTIONS',
    'INTERVIEW_SESSION_NOT_ACTIVE',
  ])('propagates completion error %s', async (code) => {
    const error = new AppError(code, 409, 'Interview cannot be completed');

    mocks.completeInterviewSession.mockRejectedValue(error);

    await expect(completeInterview(sessionInput)).rejects.toBe(error);
  });
});

// Abandon interview

describe('abandonInterview', () => {
  it('abandons an owned interview without AI calls', async () => {
    mocks.abandonInterviewSession.mockResolvedValue(
      createSession({
        status: 'abandoned',
      }),
    );

    const result = await abandonInterview(sessionInput);

    expect(mocks.abandonInterviewSession).toHaveBeenCalledExactlyOnceWith(sessionInput);

    expect(result.status).toBe('abandoned');
    expect(result).not.toHaveProperty('completedAt');

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });

  it('propagates invalid abandonment state errors', async () => {
    const error = new AppError(
      'INTERVIEW_SESSION_NOT_ACTIVE',
      409,
      'Interview session is not active',
    );

    mocks.abandonInterviewSession.mockRejectedValue(error);

    await expect(abandonInterview(sessionInput)).rejects.toBe(error);
  });
});

// Retrieve interview report

describe('getInterviewReport', () => {
  it('returns an existing report without AI generation', async () => {
    const session = createCompletedSession();

    session.report = createReport();

    mocks.findInterviewSessionById.mockResolvedValue(session);

    const result = await getInterviewReport(sessionInput);

    expect(mocks.findInterviewSessionById).toHaveBeenCalledExactlyOnceWith(userId, sessionId);

    expect(result.overallScore).toBe(80);
    expect(result.earnedScore).toBe(8);
    expect(result.maximumScore).toBe(10);
    expect(result.topicPerformance).toHaveLength(1);
    expect(result).not.toHaveProperty('generationMetadata');

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });

  it('rejects missing owned sessions', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(null);

    await expect(getInterviewReport(sessionInput)).rejects.toMatchObject({
      code: 'INTERVIEW_SESSION_NOT_FOUND',
      statusCode: 404,
    });
  });

  it.each(['in_progress', 'abandoned'] as const)(
    'rejects report retrieval for %s sessions',
    async (status) => {
      mocks.findInterviewSessionById.mockResolvedValue(createSession({ status }));

      await expect(getInterviewReport(sessionInput)).rejects.toMatchObject({
        code: 'INTERVIEW_SESSION_NOT_COMPLETED',
        statusCode: 409,
      });
    },
  );

  it('returns not found when a completed session has no report', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(createCompletedSession());

    await expect(getInterviewReport(sessionInput)).rejects.toMatchObject({
      code: 'INTERVIEW_REPORT_NOT_AVAILABLE',
      statusCode: 404,
    });

    expect(mocks.generateInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateAdaptiveInterviewQuestion).not.toHaveBeenCalled();
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();

    expect(mocks.evaluateInterviewAnswer).not.toHaveBeenCalled();
  });
});

// Generate interview report

describe('generateInterviewReport', () => {
  const reportContent = {
    summary: 'Good understanding of React hooks.',
    strengths: ['React fundamentals'],
    weaknesses: ['Effect cleanup'],
    recommendations: ['Practice cleanup functions.'],
  };

  let reportSession: InterviewSessionDocument;

  beforeEach(() => {
    reportSession = createCompletedSession();

    mocks.findInterviewSessionById.mockResolvedValue(reportSession);

    mocks.generateInterviewReport.mockResolvedValue({
      ...providerMetadata,
      data: reportContent,
    });

    mocks.saveInterviewReport.mockImplementation(
      ({ report }: { report: InterviewReportDocument }) => {
        reportSession.report = report;

        return Promise.resolve(reportSession);
      },
    );
  });

  it('generates and persists a report using trusted stored evaluations and backend scores', async () => {
    // Even unexpected numeric fields in a provider response must not override backend scoring.
    mocks.generateInterviewReport.mockResolvedValue({
      ...providerMetadata,
      data: {
        ...reportContent,
        overallScore: 100,
        earnedScore: 999,
        maximumScore: 1,
        topicPerformance: [],
      },
    });

    const result = await generateInterviewReport(sessionInput);

    expect(mocks.findInterviewSessionById).toHaveBeenCalledExactlyOnceWith(userId, sessionId);

    expect(mocks.generateInterviewReport).toHaveBeenCalledExactlyOnceWith({
      ...context,
      totalQuestions: 1,
      answeredQuestions: 1,
      skippedQuestions: 0,
      overallScore: 80,
      evaluations: [
        {
          topic: validQuestion.topic,
          score: validEvaluation.score,
          feedback: validEvaluation.feedback,
        },
      ],
    });

    expect(mocks.saveInterviewReport).toHaveBeenCalledExactlyOnceWith({
      ...sessionInput,
      report: {
        ...reportContent,
        totalQuestions: 1,
        answeredQuestions: 1,
        skippedQuestions: 0,
        earnedScore: 8,
        maximumScore: 10,
        overallScore: 80,
        topicPerformance: [
          {
            topic: validQuestion.topic,
            totalQuestions: 1,
            answeredQuestions: 1,
            skippedQuestions: 0,
            earnedScore: 8,
            maximumScore: 10,
            percentage: 80,
          },
        ],
        generationMetadata: {
          ...providerMetadata,
          promptVersion: INTERVIEW_PROMPT_VERSION,
          durationMs: expect.any(Number) as unknown,
          generatedAt: expect.any(Date) as unknown,
        },
        generatedAt: expect.any(Date) as unknown,
      },
    });

    expect(result.overallScore).toBe(80);
    expect(result.earnedScore).toBe(8);
    expect(result.maximumScore).toBe(10);
    expect(result.summary).toBe(reportContent.summary);
    expect(result).not.toHaveProperty('generationMetadata');
  });

  it('returns an existing report without making another provider call', async () => {
    reportSession.report = createReport();

    const result = await generateInterviewReport(sessionInput);

    expect(result.overallScore).toBe(80);
    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();
    expect(mocks.saveInterviewReport).not.toHaveBeenCalled();
  });

  it('rejects a missing owned session before report generation', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(null);

    await expect(generateInterviewReport(sessionInput)).rejects.toMatchObject({
      code: 'INTERVIEW_SESSION_NOT_FOUND',
      statusCode: 404,
    });

    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();
    expect(mocks.saveInterviewReport).not.toHaveBeenCalled();
  });

  it.each(['in_progress', 'abandoned'] as const)(
    'rejects report generation for %s sessions',
    async (status) => {
      mocks.findInterviewSessionById.mockResolvedValue(createSession({ status }));

      await expect(generateInterviewReport(sessionInput)).rejects.toMatchObject({
        code: 'INTERVIEW_SESSION_NOT_COMPLETED',
        statusCode: 409,
      });

      expect(mocks.generateInterviewReport).not.toHaveBeenCalled();
      expect(mocks.saveInterviewReport).not.toHaveBeenCalled();
    },
  );

  it('rejects incomplete completed-session data before generation', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(
      createSession({
        status: 'completed',
        completedAt,
        config: { ...config, totalQuestions: 2 },
        questions: [createAnsweredQuestion()],
      }),
    );

    await expect(generateInterviewReport(sessionInput)).rejects.toMatchObject({
      code: 'INTERVIEW_REPORT_INVALID_SESSION',
      statusCode: 409,
    });

    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();
    expect(mocks.saveInterviewReport).not.toHaveBeenCalled();
  });

  it('rejects missing evaluation data before generation', async () => {
    mocks.findInterviewSessionById.mockResolvedValue(
      createSession({
        status: 'completed',
        completedAt,
        config: { ...config, totalQuestions: 1 },
        questions: [{ ...createPendingQuestion(), status: 'answered' }],
      }),
    );

    await expect(generateInterviewReport(sessionInput)).rejects.toMatchObject({
      code: 'INTERVIEW_REPORT_INVALID_SESSION',
      statusCode: 409,
    });

    expect(mocks.generateInterviewReport).not.toHaveBeenCalled();
    expect(mocks.saveInterviewReport).not.toHaveBeenCalled();
  });

  it('includes skipped questions in scores without sending skipped evaluations to AI', async () => {
    reportSession = createSession({
      status: 'completed',
      completedAt,
      config: { ...config, totalQuestions: 2 },
      currentQuestionIndex: 1,
      questions: [
        createAnsweredQuestion(),
        {
          ...createSkippedQuestion(),
          ...nextQuestion,
          _id: new Types.ObjectId(nextQuestionId),
          questionNumber: 2,
        },
      ],
    });

    mocks.findInterviewSessionById.mockResolvedValue(reportSession);

    const result = await generateInterviewReport(sessionInput);

    expect(mocks.generateInterviewReport).toHaveBeenCalledExactlyOnceWith({
      ...context,
      totalQuestions: 2,
      answeredQuestions: 1,
      skippedQuestions: 1,
      overallScore: 40,
      evaluations: [
        {
          topic: validQuestion.topic,
          score: validEvaluation.score,
          feedback: validEvaluation.feedback,
        },
      ],
    });

    expect(result.overallScore).toBe(40);
    expect(result.earnedScore).toBe(8);
    expect(result.maximumScore).toBe(20);
    expect(result.topicPerformance[0]?.percentage).toBe(40);
  });

  it('supports completed interviews where every question was skipped', async () => {
    reportSession = createSession({
      status: 'completed',
      completedAt,
      config: { ...config, totalQuestions: 1 },
      questions: [createSkippedQuestion()],
    });

    mocks.findInterviewSessionById.mockResolvedValue(reportSession);

    mocks.generateInterviewReport.mockResolvedValue({
      ...providerMetadata,
      data: {
        summary: 'No answers were submitted.',
        strengths: [],
        weaknesses: ['No technical performance could be assessed.'],
        recommendations: ['Attempt the questions in the next interview.'],
      },
    });

    const result = await generateInterviewReport(sessionInput);

    expect(mocks.generateInterviewReport).toHaveBeenCalledExactlyOnceWith({
      ...context,
      totalQuestions: 1,
      answeredQuestions: 0,
      skippedQuestions: 1,
      overallScore: 0,
      evaluations: [],
    });

    expect(result.overallScore).toBe(0);
    expect(result.answeredQuestions).toBe(0);
    expect(result.skippedQuestions).toBe(1);
  });

  it('does not persist a report when AI generation fails', async () => {
    const error = new AppError('GEMINI_SERVICE_UNAVAILABLE', 503, 'AI service unavailable');

    mocks.generateInterviewReport.mockRejectedValue(error);

    await expect(generateInterviewReport(sessionInput)).rejects.toBe(error);

    expect(mocks.generateInterviewReport).toHaveBeenCalledTimes(1);
    expect(mocks.saveInterviewReport).not.toHaveBeenCalled();
  });

  it('propagates repository errors without retrying AI', async () => {
    const error = new Error('Database write failed');

    mocks.saveInterviewReport.mockRejectedValue(error);

    await expect(generateInterviewReport(sessionInput)).rejects.toBe(error);

    expect(mocks.generateInterviewReport).toHaveBeenCalledTimes(1);
    expect(mocks.saveInterviewReport).toHaveBeenCalledTimes(1);
  });

  it.each(['INTERVIEW_REPORT_ALREADY_EXISTS', 'INTERVIEW_CONCURRENT_MODIFICATION'])(
    'returns the winning report after a concurrent save conflict: %s',
    async (code) => {
      const winningSession = createCompletedSession();
      winningSession.report = {
        ...createReport(),
        summary: 'Report persisted by the concurrent request.',
      };

      mocks.findInterviewSessionById
        .mockResolvedValueOnce(reportSession)
        .mockResolvedValueOnce(winningSession);

      mocks.saveInterviewReport.mockRejectedValue(
        new AppError(code, 409, 'Concurrent report save'),
      );

      const result = await generateInterviewReport(sessionInput);

      expect(result.summary).toBe('Report persisted by the concurrent request.');
      expect(mocks.generateInterviewReport).toHaveBeenCalledTimes(1);
      expect(mocks.saveInterviewReport).toHaveBeenCalledTimes(1);
      expect(mocks.findInterviewSessionById).toHaveBeenCalledTimes(2);
      expect(mocks.findInterviewSessionById).toHaveBeenLastCalledWith(userId, sessionId);
    },
  );

  it('propagates a concurrent modification if no report was persisted', async () => {
    const error = new AppError('INTERVIEW_CONCURRENT_MODIFICATION', 409, 'Concurrent modification');

    mocks.saveInterviewReport.mockRejectedValue(error);

    await expect(generateInterviewReport(sessionInput)).rejects.toBe(error);

    expect(mocks.generateInterviewReport).toHaveBeenCalledTimes(1);
    expect(mocks.saveInterviewReport).toHaveBeenCalledTimes(1);
    expect(mocks.findInterviewSessionById).toHaveBeenCalledTimes(2);
  });

  it('rejects an unexpected repository result without a persisted report', async () => {
    mocks.saveInterviewReport.mockResolvedValue(createCompletedSession());

    await expect(generateInterviewReport(sessionInput)).rejects.toMatchObject({
      code: 'INTERVIEW_REPORT_PERSISTENCE_FAILED',
      statusCode: 500,
    });

    expect(mocks.generateInterviewReport).toHaveBeenCalledTimes(1);
    expect(mocks.saveInterviewReport).toHaveBeenCalledTimes(1);
  });
});

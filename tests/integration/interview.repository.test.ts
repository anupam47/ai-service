import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { InterviewSessionModel } from '../../src/modules/interview/interview.model.js';

import {
  abandonInterviewSession,
  appendInterviewQuestion,
  completeInterviewSession,
  createInterviewSession,
  findActiveInterviewSessions,
  findInterviewSessionById,
  findInterviewSessions,
  saveInterviewAnswer,
  saveInterviewReport,
  skipInterviewQuestion,
} from '../../src/modules/interview/interview.repository.js';

import type {
  GeneratedInterviewQuestion,
  InterviewSessionDocument,
} from '../../src/modules/interview/interview.repository.js';

import type {
  InterviewAIMetadata,
  InterviewReportDocument,
} from '../../src/modules/interview/interview.types.js';

const USER_ID = new Types.ObjectId().toHexString();
const OTHER_USER_ID = new Types.ObjectId().toHexString();

const STARTED_AT = new Date('2026-01-01T10:00:00.000Z');
const GENERATED_AT = new Date('2026-01-01T10:00:05.000Z');
const ANSWERED_AT = new Date('2026-01-01T10:01:00.000Z');
const NEXT_QUESTION_AT = new Date('2026-01-01T10:01:05.000Z');
const COMPLETED_AT = new Date('2026-01-01T10:02:00.000Z');
const REPORT_AT = new Date('2026-01-01T10:02:05.000Z');

let mongoServer: MongoMemoryServer;

function createMetadata(generatedAt = GENERATED_AT): InterviewAIMetadata {
  return {
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    promptVersion: '1.0.0',
    usage: {
      inputTokens: 100,
      outputTokens: 100,
      totalTokens: 200,
    },
    durationMs: 500,
    generatedAt,
  };
}

function createQuestion(generatedAt = GENERATED_AT): GeneratedInterviewQuestion {
  return {
    question: 'How does React useEffect work?',
    topic: 'React Hooks',
    difficulty: 'intermediate',
    expectedAnswer: 'useEffect synchronizes components with external systems.',
    keyPoints: ['Dependency array', 'Cleanup function'],
    maxScore: 10,
    generationMetadata: createMetadata(generatedAt),
    generatedAt,
  };
}

async function createSession(
  totalQuestions = 5,
  userId = USER_ID,
): Promise<InterviewSessionDocument> {
  return createInterviewSession({
    userId,
    config: {
      technology: 'React',
      experienceYears: 3,
      difficulty: 'intermediate',
      interviewType: 'technical',
      totalQuestions,
    },
    firstQuestion: createQuestion(),
    startedAt: STARTED_AT,
  });
}

function getCurrentQuestionId(session: InterviewSessionDocument): string {
  const question = session.questions[session.currentQuestionIndex];

  if (!question) {
    throw new Error('Current question is missing');
  }

  return question._id.toHexString();
}

function getSessionId(session: Pick<InterviewSessionDocument, '_id'>): string {
  return session._id.toHexString();
}

function createAnswerInput(session: InterviewSessionDocument) {
  return {
    userId: USER_ID,
    sessionId: getSessionId(session),
    questionId: getCurrentQuestionId(session),
    candidateAnswer: 'useEffect runs side effects after rendering.',
    evaluation: {
      score: 8,
      feedback: 'Good understanding of effects.',
      strengths: ['Side effects'],
      missingKeyPoints: ['Cleanup function'],
      improvedAnswer: 'useEffect synchronizes external systems and supports cleanup.',
    },
    evaluationMetadata: createMetadata(ANSWERED_AT),
    answeredAt: ANSWERED_AT,
  };
}

async function answerSession(session: InterviewSessionDocument): Promise<InterviewSessionDocument> {
  return saveInterviewAnswer(createAnswerInput(session));
}

async function createCompletedSession(): Promise<InterviewSessionDocument> {
  const session = await createSession(1);

  await answerSession(session);

  return completeInterviewSession({
    userId: USER_ID,
    sessionId: getSessionId(session),
    completedAt: COMPLETED_AT,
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
        topic: 'React Hooks',
        totalQuestions: 1,
        answeredQuestions: 1,
        skippedQuestions: 0,
        earnedScore: 8,
        maximumScore: 10,
        percentage: 80,
      },
    ],
    summary: 'Good understanding of React hooks.',
    strengths: ['Side effects'],
    weaknesses: ['Cleanup functions'],
    recommendations: ['Practice effect cleanup.'],
    generationMetadata: createMetadata(REPORT_AT),
    generatedAt: REPORT_AT,
  };
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();

  await mongoose.connect(mongoServer.getUri(), {
    dbName: 'interview_repository_test',
  });

  await InterviewSessionModel.init();
}, 60_000);

beforeEach(async () => {
  await InterviewSessionModel.deleteMany({});
});

afterAll(async () => {
  await mongoose.disconnect();

  await mongoServer.stop();
});

describe('Interview repository integration', () => {
  describe('Session creation and retrieval', () => {
    it('creates and persists an interview session', async () => {
      const session = await createSession();

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored).not.toBeNull();
      expect(stored?.status).toBe('in_progress');
      expect(stored?.questions).toHaveLength(1);
      expect(stored?.questions[0]?.status).toBe('pending');
      expect(stored?.currentQuestionIndex).toBe(0);
      expect(stored?.schemaVersion).toBe(1);
    });

    it('rejects invalid user identifiers', async () => {
      await expect(createSession(5, 'invalid-user-id')).rejects.toMatchObject({
        code: 'INTERVIEW_INVALID_IDENTIFIER',
        statusCode: 400,
      });
    });

    it('rejects invalid session identifiers', async () => {
      await expect(findInterviewSessionById(USER_ID, 'invalid-id')).rejects.toMatchObject({
        code: 'INTERVIEW_INVALID_IDENTIFIER',
        statusCode: 400,
      });
    });

    it('returns null for a missing session', async () => {
      const result = await findInterviewSessionById(USER_ID, new Types.ObjectId().toHexString());

      expect(result).toBeNull();
    });

    it('prevents cross-user session retrieval', async () => {
      const session = await createSession();

      const result = await findInterviewSessionById(OTHER_USER_ID, getSessionId(session));

      expect(result).toBeNull();
    });

    it('rejects invalid session data before persistence', async () => {
      await expect(createSession(0)).rejects.toMatchObject({
        name: 'ValidationError',
      });

      expect(await InterviewSessionModel.countDocuments()).toBe(0);
    });
  });

  describe('History and active sessions', () => {
    it('returns only sessions owned by the user', async () => {
      await createSession();
      await createSession();
      await createSession(5, OTHER_USER_ID);

      const result = await findInterviewSessions({
        userId: USER_ID,
      });

      expect(result.sessions).toHaveLength(2);
      expect(result.pagination.total).toBe(2);
    });

    it('supports pagination', async () => {
      await createSession();
      await createSession();
      await createSession();

      const result = await findInterviewSessions({
        userId: USER_ID,
        page: 2,
        limit: 2,
      });

      expect(result.sessions).toHaveLength(1);

      expect(result.pagination).toEqual({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
        hasNextPage: false,
        hasPreviousPage: true,
      });
    });

    it('rejects invalid pagination', async () => {
      await expect(
        findInterviewSessions({
          userId: USER_ID,
          page: 0,
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_INVALID_PAGINATION',
      });
    });

    it('rejects excessive page sizes', async () => {
      await expect(
        findInterviewSessions({
          userId: USER_ID,
          limit: 51,
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_INVALID_PAGINATION',
      });
    });

    it('filters history by session status', async () => {
      await createSession();
      await createCompletedSession();

      const result = await findInterviewSessions({
        userId: USER_ID,
        status: 'completed',
      });

      expect(result.sessions).toHaveLength(1);
      expect(result.sessions[0]?.status).toBe('completed');
    });

    it('returns only active sessions belonging to the user', async () => {
      await createSession();
      await createCompletedSession();
      await createSession(5, OTHER_USER_ID);

      const abandoned = await createSession();

      await abandonInterviewSession({
        userId: USER_ID,
        sessionId: getSessionId(abandoned),
      });

      const result = await findActiveInterviewSessions(USER_ID);

      expect(result).toHaveLength(1);
      expect(result[0]?.status).toBe('in_progress');
    });

    it('returns empty history for a user without sessions', async () => {
      const result = await findInterviewSessions({
        userId: USER_ID,
      });

      expect(result.sessions).toEqual([]);
      expect(result.pagination.total).toBe(0);
      expect(result.pagination.totalPages).toBe(0);
    });

    it('sorts history by newest session first', async () => {
      const first = await createSession();
      const second = await createSession();

      const result = await findInterviewSessions({
        userId: USER_ID,
      });

      expect(result.sessions.map(getSessionId)).toEqual([
        getSessionId(second),
        getSessionId(first),
      ]);
    });
  });

  describe('Answer persistence', () => {
    it('persists candidate answer and evaluation', async () => {
      const session = await createSession();

      await answerSession(session);

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored?.questions[0]?.status).toBe('answered');
      expect(stored?.questions[0]?.evaluation?.score).toBe(8);
      expect(stored?.questions[0]?.answeredAt).toEqual(ANSWERED_AT);

      expect(stored?.questions[0]?.candidateAnswer).toBe(
        'useEffect runs side effects after rendering.',
      );

      expect(stored?.questions[0]?.evaluationMetadata?.provider).toBe('gemini');
    });

    it('rejects duplicate answer submissions', async () => {
      const session = await createSession();

      await answerSession(session);

      await expect(answerSession(session)).rejects.toMatchObject({
        code: 'INTERVIEW_QUESTION_ALREADY_RESOLVED',
        statusCode: 409,
      });
    });

    it('rejects blank answers', async () => {
      const session = await createSession();

      await expect(
        saveInterviewAnswer({
          ...createAnswerInput(session),
          candidateAnswer: '   ',
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_INVALID_CANDIDATE_ANSWER',
      });
    });

    it('rejects cross-user answer submissions', async () => {
      const session = await createSession();

      await expect(
        saveInterviewAnswer({
          ...createAnswerInput(session),
          userId: OTHER_USER_ID,
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_SESSION_NOT_FOUND',
        statusCode: 404,
      });
    });

    it('rejects answers for a non-current question', async () => {
      const session = await createSession();

      await expect(
        saveInterviewAnswer({
          ...createAnswerInput(session),
          questionId: new Types.ObjectId().toHexString(),
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_QUESTION_NOT_CURRENT',
      });
    });

    it('rejects invalid evaluation scores without persisting changes', async () => {
      const session = await createSession();
      const input = createAnswerInput(session);

      await expect(
        saveInterviewAnswer({
          ...input,
          evaluation: {
            ...input.evaluation,
            score: 11,
          },
        }),
      ).rejects.toMatchObject({
        name: 'ValidationError',
      });

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored?.questions[0]?.status).toBe('pending');
      expect(stored?.questions[0]?.evaluation).toBeUndefined();
    });
  });

  describe('Question skipping', () => {
    it('persists skipped status without evaluation', async () => {
      const session = await createSession();

      await skipInterviewQuestion({
        userId: USER_ID,
        sessionId: getSessionId(session),
        questionId: getCurrentQuestionId(session),
        skippedAt: ANSWERED_AT,
      });

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored?.questions[0]?.status).toBe('skipped');
      expect(stored?.questions[0]?.skippedAt).toEqual(ANSWERED_AT);
      expect(stored?.questions[0]?.evaluation).toBeUndefined();
      expect(stored?.questions[0]?.candidateAnswer).toBeUndefined();
    });

    it('rejects skipping an answered question', async () => {
      const session = await createSession();

      await answerSession(session);

      await expect(
        skipInterviewQuestion({
          userId: USER_ID,
          sessionId: getSessionId(session),
          questionId: getCurrentQuestionId(session),
          skippedAt: ANSWERED_AT,
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_QUESTION_ALREADY_RESOLVED',
      });
    });
  });

  describe('Next question persistence', () => {
    it('appends the next question after an answer', async () => {
      const session = await createSession(2);

      await answerSession(session);

      const updated = await appendInterviewQuestion({
        userId: USER_ID,
        sessionId: getSessionId(session),
        previousQuestionId: getCurrentQuestionId(session),
        question: {
          ...createQuestion(NEXT_QUESTION_AT),
          question: 'How does React useMemo work?',
        },
      });

      expect(updated.questions).toHaveLength(2);
      expect(updated.currentQuestionIndex).toBe(1);
      expect(updated.questions[1]?.questionNumber).toBe(2);
      expect(updated.questions[1]?.status).toBe('pending');
    });

    it('rejects appending while a question is pending', async () => {
      const session = await createSession();

      await expect(
        appendInterviewQuestion({
          userId: USER_ID,
          sessionId: getSessionId(session),
          previousQuestionId: getCurrentQuestionId(session),
          question: createQuestion(NEXT_QUESTION_AT),
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_CURRENT_QUESTION_PENDING',
      });
    });

    it('rejects questions beyond the configured limit', async () => {
      const session = await createSession(1);

      await answerSession(session);

      await expect(
        appendInterviewQuestion({
          userId: USER_ID,
          sessionId: getSessionId(session),
          previousQuestionId: getCurrentQuestionId(session),
          question: createQuestion(NEXT_QUESTION_AT),
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_QUESTION_LIMIT_REACHED',
      });
    });

    it('rejects stale next-question requests', async () => {
      const session = await createSession(3);

      await answerSession(session);

      const input = {
        userId: USER_ID,
        sessionId: getSessionId(session),
        previousQuestionId: getCurrentQuestionId(session),
        question: createQuestion(NEXT_QUESTION_AT),
      };

      await appendInterviewQuestion(input);

      await expect(appendInterviewQuestion(input)).rejects.toMatchObject({
        code: 'INTERVIEW_QUESTION_NOT_CURRENT',
      });
    });
  });

  describe('Session completion and abandonment', () => {
    it('persists completed session status', async () => {
      const session = await createCompletedSession();

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored?.status).toBe('completed');
      expect(stored?.completedAt).toEqual(COMPLETED_AT);
      expect(stored?.report).toBeUndefined();
    });

    it('rejects completion with missing questions', async () => {
      const session = await createSession(2);

      await answerSession(session);

      await expect(
        completeInterviewSession({
          userId: USER_ID,
          sessionId: getSessionId(session),
          completedAt: COMPLETED_AT,
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_QUESTIONS_INCOMPLETE',
      });
    });

    it('rejects completion with pending questions', async () => {
      const session = await createSession(1);

      await expect(
        completeInterviewSession({
          userId: USER_ID,
          sessionId: getSessionId(session),
          completedAt: COMPLETED_AT,
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_PENDING_QUESTIONS',
      });
    });

    it('persists abandoned status', async () => {
      const session = await createSession();

      await abandonInterviewSession({
        userId: USER_ID,
        sessionId: getSessionId(session),
      });

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored?.status).toBe('abandoned');
      expect(stored?.questions).toHaveLength(1);
      expect(stored?.completedAt).toBeUndefined();
    });

    it('rejects answers after abandonment', async () => {
      const session = await createSession();

      await abandonInterviewSession({
        userId: USER_ID,
        sessionId: getSessionId(session),
      });

      await expect(answerSession(session)).rejects.toMatchObject({
        code: 'INTERVIEW_SESSION_NOT_ACTIVE',
      });
    });

    it('rejects abandonment of a completed session', async () => {
      const session = await createCompletedSession();

      await expect(
        abandonInterviewSession({
          userId: USER_ID,
          sessionId: getSessionId(session),
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_SESSION_NOT_ACTIVE',
      });
    });
  });

  describe('Report persistence', () => {
    it('persists a valid performance report', async () => {
      const session = await createCompletedSession();

      await saveInterviewReport({
        userId: USER_ID,
        sessionId: getSessionId(session),
        report: createReport(),
      });

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored?.report?.overallScore).toBe(80);
      expect(stored?.report?.earnedScore).toBe(8);
      expect(stored?.report?.topicPerformance).toHaveLength(1);
    });

    it('rejects reports for active sessions', async () => {
      const session = await createSession();

      await expect(
        saveInterviewReport({
          userId: USER_ID,
          sessionId: getSessionId(session),
          report: createReport(),
        }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_SESSION_NOT_COMPLETED',
      });
    });

    it('rejects overwriting an existing report', async () => {
      const session = await createCompletedSession();

      const input = {
        userId: USER_ID,
        sessionId: getSessionId(session),
        report: createReport(),
      };

      await saveInterviewReport(input);

      await expect(saveInterviewReport(input)).rejects.toMatchObject({
        code: 'INTERVIEW_REPORT_ALREADY_EXISTS',
      });
    });

    it('rejects incorrect report scores before persistence', async () => {
      const session = await createCompletedSession();

      await expect(
        saveInterviewReport({
          userId: USER_ID,
          sessionId: getSessionId(session),
          report: {
            ...createReport(),
            overallScore: 95,
          },
        }),
      ).rejects.toMatchObject({
        name: 'ValidationError',
      });

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored?.report).toBeUndefined();
      expect(stored?.status).toBe('completed');
    });
  });

  describe('Concurrency protection', () => {
    it('allows only one concurrent answer submission', async () => {
      const session = await createSession();

      const results = await Promise.allSettled([answerSession(session), answerSession(session)]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);

      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored?.questions[0]?.status).toBe('answered');
      expect(stored?.questions[0]?.evaluation?.score).toBe(8);
    });

    it('allows only one concurrent next-question append', async () => {
      const session = await createSession(3);

      await answerSession(session);

      const input = {
        userId: USER_ID,
        sessionId: getSessionId(session),
        previousQuestionId: getCurrentQuestionId(session),
        question: createQuestion(NEXT_QUESTION_AT),
      };

      const results = await Promise.allSettled([
        appendInterviewQuestion(input),
        appendInterviewQuestion(input),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);

      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);

      const stored = await findInterviewSessionById(USER_ID, getSessionId(session));

      expect(stored?.questions).toHaveLength(2);
      expect(stored?.currentQuestionIndex).toBe(1);
    });

    it('rejects stale document writes through optimistic concurrency', async () => {
      const session = await createSession();

      const first = await findInterviewSessionById(USER_ID, getSessionId(session));

      const second = await findInterviewSessionById(USER_ID, getSessionId(session));

      if (!first || !second) {
        throw new Error('Test session is missing');
      }

      first.status = 'abandoned';
      second.status = 'abandoned';

      await first.save();

      await expect(second.save()).rejects.toMatchObject({
        name: 'VersionError',
      });
    });
  });

  describe('Database indexes', () => {
    it('creates the user history index in MongoDB', async () => {
      const indexes = await InterviewSessionModel.collection.indexes();

      expect(indexes.some((index) => index.name === 'interview_user_history_sort_idx')).toBe(true);
    });

    it('creates the active session index in MongoDB', async () => {
      const indexes = await InterviewSessionModel.collection.indexes();

      expect(indexes.some((index) => index.name === 'interview_user_status_updated_sort_idx')).toBe(
        true,
      );
    });
  });
});

import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import {
  InterviewSessionModel,
  interviewSessionSchema,
} from '../../src/modules/interview/interview.model.js';

import {
  INTERVIEW_COLLECTION_NAME,
  INTERVIEW_DEFAULTS,
} from '../../src/modules/interview/interview.constants.js';

import type {
  InterviewAIMetadata,
  InterviewQuestionDocument,
  InterviewReportDocument,
} from '../../src/modules/interview/interview.types.js';

const STARTED_AT = new Date('2026-01-01T10:00:00.000Z');
const GENERATED_AT = new Date('2026-01-01T10:00:05.000Z');
const ANSWERED_AT = new Date('2026-01-01T10:01:00.000Z');
const COMPLETED_AT = new Date('2026-01-01T10:02:00.000Z');
const REPORT_AT = new Date('2026-01-01T10:02:05.000Z');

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

function createQuestion(questionNumber = 1): InterviewQuestionDocument {
  return {
    _id: new Types.ObjectId(),
    questionNumber,
    question: 'How does React useEffect work?',
    topic: 'React Hooks',
    difficulty: 'intermediate',
    expectedAnswer: 'useEffect synchronizes a component with external systems.',
    keyPoints: ['Dependency array', 'Cleanup function'],
    maxScore: 10,
    status: 'pending',
    generationMetadata: createMetadata(),
    generatedAt: GENERATED_AT,
  };
}

function createAnsweredQuestion(questionNumber = 1): InterviewQuestionDocument {
  return {
    ...createQuestion(questionNumber),
    status: 'answered',
    candidateAnswer: 'useEffect runs side effects after rendering.',
    evaluation: {
      score: 8,
      feedback: 'Good understanding of effects.',
      strengths: ['Understands side effects'],
      missingKeyPoints: ['Cleanup function'],
      improvedAnswer: 'useEffect synchronizes external systems and supports cleanup.',
    },
    evaluationMetadata: createMetadata(ANSWERED_AT),
    answeredAt: ANSWERED_AT,
  };
}

function createSession(totalQuestions = 5) {
  return new InterviewSessionModel({
    userId: new Types.ObjectId(),
    config: {
      technology: 'React',
      experienceYears: 3,
      difficulty: 'intermediate',
      interviewType: 'technical',
      totalQuestions,
    },
    questions: [createQuestion()],
    startedAt: STARTED_AT,
  });
}

function createCompletedSession() {
  const session = createSession(1);

  session.questions = [createAnsweredQuestion()];
  session.status = 'completed';
  session.completedAt = COMPLETED_AT;

  return session;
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

describe('Interview session model', () => {
  describe('Model configuration', () => {
    it('uses the expected collection', () => {
      expect(InterviewSessionModel.collection.name).toBe(INTERVIEW_COLLECTION_NAME);
    });

    it('enables optimistic concurrency', () => {
      expect(interviewSessionSchema.options.optimisticConcurrency).toBe(true);
    });

    it('uses the expected version key', () => {
      expect(interviewSessionSchema.options.versionKey).toBe('__v');
    });

    it('registers the user history index', () => {
      const indexes = interviewSessionSchema.indexes();

      expect(
        indexes.some(
          ([fields, options]) =>
            fields.userId === 1 &&
            fields.createdAt === -1 &&
            options.name === 'interview_user_history_sort_idx',
        ),
      ).toBe(true);
    });

    it('registers the active session index', () => {
      const indexes = interviewSessionSchema.indexes();

      expect(
        indexes.some(
          ([fields, options]) =>
            fields.userId === 1 &&
            fields.status === 1 &&
            fields.updatedAt === -1 &&
            options.name === 'interview_user_status_updated_sort_idx',
        ),
      ).toBe(true);
    });
  });

  describe('Session field validation', () => {
    it('accepts a valid initial session', async () => {
      const session = createSession();

      await expect(session.validate()).resolves.toBeUndefined();
    });

    it('applies session defaults', () => {
      const session = createSession();

      expect(session.status).toBe(INTERVIEW_DEFAULTS.SESSION_STATUS);

      expect(session.currentQuestionIndex).toBe(0);
      expect(session.schemaVersion).toBe(1);
    });

    it('rejects zero configured questions', async () => {
      const session = createSession(0);

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects more than ten configured questions', async () => {
      const session = createSession(11);

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects fractional question counts', async () => {
      const session = createSession(2.5);

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects empty question arrays', async () => {
      const session = createSession();

      session.questions = [];

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects invalid experience values', async () => {
      const session = createSession();

      session.config.experienceYears = -1;

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });
  });

  describe('Question integrity', () => {
    it('rejects incorrect question numbering', async () => {
      const session = createSession();

      session.questions = [createQuestion(2)];

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects an incorrect current question index', async () => {
      const session = createSession();

      session.currentQuestionIndex = 1;

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects multiple pending questions', async () => {
      const session = createSession();

      session.questions = [createQuestion(1), createQuestion(2)];

      session.currentQuestionIndex = 1;

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects a pending question with an answer', async () => {
      const session = createSession();

      session.questions = [
        {
          ...createQuestion(),
          candidateAnswer: 'Unexpected answer',
        },
      ];

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects answered questions without evaluation', async () => {
      const session = createSession();

      session.questions = [
        {
          ...createQuestion(),
          status: 'answered',
          candidateAnswer: 'My answer',
          answeredAt: ANSWERED_AT,
        },
      ];

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('accepts a valid answered question', async () => {
      const session = createSession();

      session.questions = [createAnsweredQuestion()];

      await expect(session.validate()).resolves.toBeUndefined();
    });

    it('accepts a valid skipped question', async () => {
      const session = createSession();

      session.questions = [
        {
          ...createQuestion(),
          status: 'skipped',
          skippedAt: ANSWERED_AT,
        },
      ];

      await expect(session.validate()).resolves.toBeUndefined();
    });

    it('rejects skipped questions without skippedAt', async () => {
      const session = createSession();

      session.questions = [
        {
          ...createQuestion(),
          status: 'skipped',
        },
      ];

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects skipped questions containing evaluation', async () => {
      const session = createSession();

      session.questions = [
        {
          ...createAnsweredQuestion(),
          status: 'skipped',
          skippedAt: ANSWERED_AT,
        },
      ];

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects question difficulty mismatch', async () => {
      const session = createSession();

      session.questions = [
        {
          ...createQuestion(),
          difficulty: 'advanced',
        },
      ];

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects questions exceeding the configured count', async () => {
      const session = createSession(1);

      session.questions = [createAnsweredQuestion(1), createQuestion(2)];

      session.currentQuestionIndex = 1;

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects answers recorded before question generation', async () => {
      const session = createSession();

      session.questions = [
        {
          ...createAnsweredQuestion(),
          answeredAt: STARTED_AT,
        },
      ];

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });
  });

  describe('Session lifecycle integrity', () => {
    it('accepts an in-progress session without pending questions', async () => {
      const session = createSession();

      session.questions = [createAnsweredQuestion()];

      await expect(session.validate()).resolves.toBeUndefined();
    });

    it('accepts a completed session without a report', async () => {
      const session = createCompletedSession();

      await expect(session.validate()).resolves.toBeUndefined();
    });

    it('rejects completed sessions with pending questions', async () => {
      const session = createSession(1);

      session.status = 'completed';
      session.completedAt = COMPLETED_AT;

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects completed sessions with missing questions', async () => {
      const session = createSession(5);

      session.questions = [createAnsweredQuestion()];
      session.status = 'completed';
      session.completedAt = COMPLETED_AT;

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects completed sessions without completedAt', async () => {
      const session = createSession(1);

      session.questions = [createAnsweredQuestion()];
      session.status = 'completed';

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects completedAt on active sessions', async () => {
      const session = createSession();

      session.completedAt = COMPLETED_AT;

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('accepts an abandoned session', async () => {
      const session = createSession();

      session.status = 'abandoned';

      await expect(session.validate()).resolves.toBeUndefined();
    });
  });

  describe('Report integrity', () => {
    it('accepts a valid completed interview report', async () => {
      const session = createCompletedSession();

      session.report = createReport();

      await expect(session.validate()).resolves.toBeUndefined();
    });

    it('rejects reports on active sessions', async () => {
      const session = createSession();

      session.report = createReport();

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects reports on abandoned sessions', async () => {
      const session = createSession();

      session.status = 'abandoned';
      session.report = createReport();

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects incorrect overall scores', async () => {
      const session = createCompletedSession();

      session.report = {
        ...createReport(),
        overallScore: 90,
      };

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects incorrect earned scores', async () => {
      const session = createCompletedSession();

      session.report = {
        ...createReport(),
        earnedScore: 9,
      };

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects incorrect answered question counts', async () => {
      const session = createCompletedSession();

      session.report = {
        ...createReport(),
        answeredQuestions: 0,
      };

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects incorrect topic performance', async () => {
      const session = createCompletedSession();

      session.report = {
        ...createReport(),
        topicPerformance: [
          {
            topic: 'React Hooks',
            totalQuestions: 1,
            answeredQuestions: 1,
            skippedQuestions: 0,
            earnedScore: 8,
            maximumScore: 10,
            percentage: 95,
          },
        ],
      };

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });

    it('rejects reports generated before completion', async () => {
      const session = createCompletedSession();

      session.report = {
        ...createReport(),
        generatedAt: ANSWERED_AT,
      };

      await expect(session.validate()).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });
  });
});

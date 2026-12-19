import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { InterviewSessionModel } from '../../src/modules/interview/interview.model.js';
import { INTERVIEW_PROMPT_VERSION } from '../../src/modules/interview/interview.prompts.js';
import {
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
import {
  INTERVIEW_ACTIVE_SORT,
  INTERVIEW_HISTORY_SORT,
  INTERVIEW_SUMMARY_PROJECTION,
} from '../../src/modules/interview/interview.queries.js';
import { toInterviewSessionSummaryDto } from '../../src/modules/interview/interview.mapper.js';
import type {
  InterviewAIMetadata,
  InterviewConfig,
  InterviewReportDocument,
} from '../../src/modules/interview/interview.types.js';

const userId = '507f1f77bcf86cd799439011';
const otherUserId = '507f1f77bcf86cd799439019';
const startedAt = new Date('2026-01-01T10:00:00.000Z');
const generatedAt = new Date('2026-01-01T10:01:00.000Z');
const answeredAt = new Date('2026-01-01T10:02:00.000Z');
const secondGeneratedAt = new Date('2026-01-01T10:03:00.000Z');
const skippedAt = new Date('2026-01-01T10:04:00.000Z');
const completedAt = new Date('2026-01-01T10:05:00.000Z');
const reportGeneratedAt = new Date('2026-01-01T10:06:00.000Z');

const config: InterviewConfig = {
  technology: 'React',
  experienceYears: 3,
  difficulty: 'intermediate',
  interviewType: 'technical',
  totalQuestions: 2,
};

function metadata(at: Date): InterviewAIMetadata {
  return {
    provider: 'gemini',
    model: 'internal-test-model',
    promptVersion: INTERVIEW_PROMPT_VERSION,
    usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
    durationMs: 100,
    generatedAt: at,
  };
}

function question(at: Date, second = false): GeneratedInterviewQuestion {
  return {
    question: second
      ? 'Explain cleanup functions in React useEffect.'
      : 'Explain the purpose of React useEffect.',
    topic: 'React hooks',
    difficulty: 'intermediate',
    expectedAnswer: 'useEffect synchronizes external systems.',
    keyPoints: ['External synchronization', 'Dependency array'],
    maxScore: 10,
    generationMetadata: metadata(at),
    generatedAt: at,
  };
}

function createPendingSession(owner = userId): Promise<InterviewSessionDocument> {
  return createInterviewSession({
    userId: owner,
    config,
    firstQuestion: question(generatedAt),
    startedAt,
  });
}

async function createCompletedSession(): Promise<InterviewSessionDocument> {
  const session = await createPendingSession();
  const first = session.questions[0];
  if (!first) {
    throw new Error('Missing first fixture question');
  }

  const operation = { userId, sessionId: session._id.toHexString() };

  await saveInterviewAnswer({
    ...operation,
    questionId: first._id.toHexString(),
    candidateAnswer: 'useEffect handles side effects.',
    evaluation: {
      score: 8,
      feedback: 'Good understanding of React hooks.',
      strengths: ['External synchronization'],
      missingKeyPoints: ['Cleanup function'],
      improvedAnswer: 'useEffect supports synchronization and cleanup.',
    },
    evaluationMetadata: metadata(answeredAt),
    answeredAt,
  });

  const updated = await appendInterviewQuestion({
    ...operation,
    previousQuestionId: first._id.toHexString(),
    question: question(secondGeneratedAt, true),
  });

  const second = updated.questions[1];
  if (!second) {
    throw new Error('Missing second fixture question');
  }

  await skipInterviewQuestion({
    ...operation,
    questionId: second._id.toHexString(),
    skippedAt,
  });

  return completeInterviewSession({ ...operation, completedAt });
}

function createReport(): InterviewReportDocument {
  return {
    totalQuestions: 2,
    answeredQuestions: 1,
    skippedQuestions: 1,
    earnedScore: 8,
    maximumScore: 20,
    overallScore: 40,
    topicPerformance: [
      {
        topic: 'React hooks',
        totalQuestions: 2,
        answeredQuestions: 1,
        skippedQuestions: 1,
        earnedScore: 8,
        maximumScore: 20,
        percentage: 40,
      },
    ],
    summary: 'Good understanding of React hooks.',
    strengths: ['React fundamentals'],
    weaknesses: ['Effect cleanup'],
    recommendations: ['Practice cleanup functions.'],
    generationMetadata: metadata(reportGeneratedAt),
    generatedAt: reportGeneratedAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function winningPlan(explanation: unknown): unknown {
  if (!isRecord(explanation) || !isRecord(explanation.queryPlanner)) {
    throw new Error('Missing query planner');
  }

  return explanation.queryPlanner.winningPlan;
}

let mongoServer: MongoMemoryServer;

describe('Interview read query performance', () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();

    await mongoose.connect(mongoServer.getUri(), { dbName: 'interview_query_performance_test' });
    await InterviewSessionModel.init();
  }, 60000);

  beforeEach(async () => {
    await InterviewSessionModel.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  it('returns a lean, inclusion-only history summary equivalent to the full session mapper', async () => {
    const session = await createCompletedSession();
    const stored = await saveInterviewReport({
      userId,
      sessionId: session._id.toHexString(),
      report: createReport(),
    });

    const page = await findInterviewSessions({ userId });
    expect(page.sessions).toHaveLength(1);

    const summary = page.sessions[0];
    if (!summary) {
      throw new Error('Missing history summary');
    }

    expect(summary).not.toBeInstanceOf(mongoose.Document);
    expect(summary.questions).toEqual([{ status: 'answered' }, { status: 'skipped' }]);
    expect(summary.report).toEqual({ overallScore: 40 });
    expect(summary).not.toHaveProperty('currentQuestionIndex');
    expect(summary).not.toHaveProperty('schemaVersion');
    expect(summary).not.toHaveProperty('__v');
    expect(toInterviewSessionSummaryDto(summary)).toEqual(toInterviewSessionSummaryDto(stored));
    expect(JSON.stringify(summary)).not.toContain('internal-test-model');
    expect(JSON.stringify(summary)).not.toContain('useEffect handles side effects.');
    expect(JSON.stringify(summary)).not.toContain('Practice cleanup functions.');
  });

  it('preserves absence of a report and progress for a pending session', async () => {
    const stored = await createPendingSession();

    const page = await findInterviewSessions({ userId });
    const summary = page.sessions[0];
    if (!summary) {
      throw new Error('Missing pending summary');
    }

    expect(summary.questions).toEqual([{ status: 'pending' }]);
    expect(summary.report).toBeUndefined();
    expect(toInterviewSessionSummaryDto(summary)).toEqual(toInterviewSessionSummaryDto(stored));
    expect(toInterviewSessionSummaryDto(summary)).toMatchObject({
      reportAvailable: false,
      progress: { totalQuestions: 2, generatedQuestions: 1, answeredQuestions: 0 },
    });
  });

  it('uses lean summaries for active sessions, excluding other owners and completed sessions', async () => {
    const pending = await createPendingSession();
    await createPendingSession(otherUserId);
    await createCompletedSession();

    const results = await findActiveInterviewSessions(userId, 10);

    expect(results.map((result) => result._id.toHexString())).toEqual([pending._id.toHexString()]);
    expect(results[0]).not.toBeInstanceOf(mongoose.Document);
    expect(results[0]?.questions).toEqual([{ status: 'pending' }]);
  });

  it('preserves hydrated full-session reads for mutations and detail views', async () => {
    const pending = await createPendingSession();
    const session = await findInterviewSessionById(userId, pending._id.toHexString());

    expect(session).toBeInstanceOf(mongoose.Document);
    expect(session?.questions[0]?.expectedAnswer).toBe('useEffect synchronizes external systems.');
    expect(session?.questions[0]?.generationMetadata.model).toBe('internal-test-model');
    expect(await findInterviewSessionById(otherUserId, pending._id.toHexString())).toBeNull();
  });

  it('maintains stable history pagination when timestamps are identical', async () => {
    const first = await createPendingSession();
    const second = await createPendingSession();
    const third = await createPendingSession();

    // Isolated test database. Write timestamps directly to force an exact tie.
    await InterviewSessionModel.collection.updateMany(
      { userId: new Types.ObjectId(userId) },
      { $set: { createdAt: startedAt, updatedAt: startedAt } },
    );

    const expected = [first, second, third]
      .map((session) => session._id.toHexString())
      .sort()
      .reverse();

    const pageOne = await findInterviewSessions({ userId, page: 1, limit: 2 });
    const pageTwo = await findInterviewSessions({ userId, page: 2, limit: 2 });

    expect(pageOne.sessions.map((session) => session._id.toHexString())).toEqual(
      expected.slice(0, 2),
    );
    expect(pageTwo.sessions.map((session) => session._id.toHexString())).toEqual(expected.slice(2));
    expect(pageOne.pagination).toMatchObject({ total: 3, totalPages: 2, hasNextPage: true });
    expect(pageTwo.pagination).toMatchObject({
      total: 3,
      hasNextPage: false,
      hasPreviousPage: true,
    });
    expect(
      (await findActiveInterviewSessions(userId, 2)).map((session) => session._id.toHexString()),
    ).toEqual(expected.slice(0, 2));
  });

  it('preserves status-filtered totals and an out-of-range empty page', async () => {
    await createPendingSession();
    const completed = await createCompletedSession();
    await createPendingSession(otherUserId);

    const result = await findInterviewSessions({ userId, status: 'completed' });
    expect(result.sessions.map((session) => session._id.toHexString())).toEqual([
      completed._id.toHexString(),
    ]);
    expect(result.pagination.total).toBe(1);

    const empty = await findInterviewSessions({ userId, status: 'completed', page: 2, limit: 1 });
    expect(empty.sessions).toEqual([]);
    expect(empty.pagination).toMatchObject({ total: 1, totalPages: 1, hasPreviousPage: true });
  });

  it.each([
    { indexName: 'interview_user_history_sort_idx', active: false, filtered: false },
    { indexName: 'interview_user_status_history_sort_idx', active: false, filtered: true },
    { indexName: 'interview_user_status_updated_sort_idx', active: true, filtered: true },
  ])('supports the complete sort without blocking SORT using $indexName', async (testCase) => {
    await createPendingSession();
    await createPendingSession();
    await createCompletedSession();
    await createPendingSession(otherUserId);

    const filter = {
      userId: new Types.ObjectId(userId),
      ...(testCase.filtered ? { status: 'in_progress' } : {}),
    };

    const sort = testCase.active ? INTERVIEW_ACTIVE_SORT : INTERVIEW_HISTORY_SORT;

    // Hint is used ONLY in this test to verify index eligibility.
    // Actual application queries remain unhinted.
    const explanation: unknown = await InterviewSessionModel.collection
      .find(filter, { projection: INTERVIEW_SUMMARY_PROJECTION })
      .sort(sort)
      .limit(2)
      .hint(testCase.indexName)
      .explain('executionStats');

    const plan = JSON.stringify(winningPlan(explanation));

    expect(plan).toContain('"stage":"IXSCAN"');
    expect(plan).toContain(testCase.indexName);
    expect(plan).not.toContain('"stage":"SORT"');
    expect(plan).not.toContain('"stage":"COLLSCAN"');
    expect(explanation).toMatchObject({ executionStats: { nReturned: 2 } });
  });
});

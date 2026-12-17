import assert from 'node:assert/strict';

import mongoose, { Types } from 'mongoose';

import { env } from '../src/config/env.js';
import { AppError } from '../src/shared/errors/app-error.js';

import { InterviewSessionModel } from '../src/modules/interview/interview.model.js';
import { INTERVIEW_PROMPT_VERSION } from '../src/modules/interview/interview.prompts.js';

import {
  createInterviewSession,
  saveInterviewAnswer,
  appendInterviewQuestion,
  skipInterviewQuestion,
  completeInterviewSession,
  findInterviewSessionById,
} from '../src/modules/interview/interview.repository.js';

import {
  generateInterviewReport,
  getInterviewReport,
} from '../src/modules/interview/interview.service.js';

import type {
  InterviewAIMetadata,
  InterviewConfig,
} from '../src/modules/interview/interview.types.js';

import type {
  InterviewQuestion,
  InterviewEvaluation,
} from '../src/modules/interview/interview.schema.js';

const config: InterviewConfig = {
  technology: 'React',
  experienceYears: 3,
  difficulty: 'intermediate',
  interviewType: 'technical',
  totalQuestions: 2,
};

const firstQuestion: InterviewQuestion = {
  question: 'How does the useEffect dependency array control effect execution?',
  topic: 'React useEffect',
  difficulty: 'intermediate',
  expectedAnswer:
    'Omitting the dependency array runs the effect after every commit. An empty array runs it on mount, with an additional setup and cleanup cycle in development Strict Mode.',
  keyPoints: ['Omitted dependency array', 'Empty dependency array', 'Specified dependencies'],
  maxScore: 10,
};

const secondQuestion: InterviewQuestion = {
  question: 'When should a React effect return a cleanup function?',
  topic: 'React useEffect',
  difficulty: 'intermediate',
  expectedAnswer:
    'Return cleanup to release subscriptions or other resources created by an effect.',
  keyPoints: ['Resource cleanup', 'Dependency changes', 'Component unmount'],
  maxScore: 10,
};

const candidateAnswer =
  'useEffect synchronizes components with external systems. Dependencies control when effects run.';

const evaluation: InterviewEvaluation = {
  score: 4,
  feedback:
    'Correctly identified the general purpose of useEffect but did not explain the difference between omitted and empty dependency arrays.',
  strengths: ['Understands external synchronization'],
  missingKeyPoints: ['Omitted dependency array', 'Empty dependency array'],
  improvedAnswer: firstQuestion.expectedAnswer,
};

// Seed a synthetic interview without spending Gemini quota on questions or evaluation.
function createFixtureMetadata(generatedAt: Date): InterviewAIMetadata {
  return {
    provider: 'gemini',
    model: 'smoke-test-fixture',
    promptVersion: INTERVIEW_PROMPT_VERSION,
    usage: {
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
    },
    durationMs: 0,
    generatedAt,
  };
}

async function main(): Promise<void> {
  const userId = new Types.ObjectId().toHexString();
  let sessionId: string | undefined;

  try {
    if (!env.MONGODB_URI) {
      throw new AppError('MONGODB_NOT_CONFIGURED', 503, 'MongoDB connection is required');
    }

    await mongoose.connect(env.MONGODB_URI, {
      dbName: env.MONGODB_DB_NAME,
      serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    });

    console.log('MongoDB connected successfully');

    console.log('\nStep 1: Seeding a temporary interview');

    const startedAt = new Date();
    const firstGeneratedAt = new Date();

    const session = await createInterviewSession({
      userId,
      config,
      startedAt,
      firstQuestion: {
        ...firstQuestion,
        generatedAt: firstGeneratedAt,
        generationMetadata: createFixtureMetadata(firstGeneratedAt),
      },
    });

    sessionId = session._id.toHexString();

    const firstQuestionId = session.questions[0]?._id.toHexString();

    if (!firstQuestionId) {
      throw new Error('Smoke test first question was not persisted');
    }

    const answeredAt = new Date();

    await saveInterviewAnswer({
      userId,
      sessionId,
      questionId: firstQuestionId,
      candidateAnswer,
      evaluation,
      answeredAt,
      evaluationMetadata: createFixtureMetadata(answeredAt),
    });

    const secondGeneratedAt = new Date();

    const updatedSession = await appendInterviewQuestion({
      userId,
      sessionId,
      previousQuestionId: firstQuestionId,
      question: {
        ...secondQuestion,
        generatedAt: secondGeneratedAt,
        generationMetadata: createFixtureMetadata(secondGeneratedAt),
      },
    });

    const secondQuestionId = updatedSession.questions[1]?._id.toHexString();

    if (!secondQuestionId) {
      throw new Error('Smoke test second question was not persisted');
    }

    await skipInterviewQuestion({
      userId,
      sessionId,
      questionId: secondQuestionId,
      skippedAt: new Date(),
    });

    const completed = await completeInterviewSession({
      userId,
      sessionId,
      completedAt: new Date(),
    });

    assert.equal(completed.status, 'completed');
    assert.equal(completed.report, undefined);

    const input = { userId, sessionId };

    console.log('Temporary interview completed');
    console.log('\nStep 2: Generating and persisting the report using Gemini');

    const startedReportAt = Date.now();
    const report = await generateInterviewReport(input);
    const durationMs = Date.now() - startedReportAt;

    assert.equal(report.totalQuestions, 2);
    assert.equal(report.answeredQuestions, 1);
    assert.equal(report.skippedQuestions, 1);
    assert.equal(report.earnedScore, 4);
    assert.equal(report.maximumScore, 20);
    assert.equal(report.overallScore, 20);
    assert.equal(report.topicPerformance.length, 1);
    assert.equal(report.topicPerformance[0]?.percentage, 20);

    const stored = await findInterviewSessionById(userId, sessionId);

    assert.ok(stored?.report, 'Generated report must be persisted');
    assert.equal(stored.report.overallScore, 20);

    console.log('\nStep 3: Verifying stored report retrieval and repeated generation');

    const retrieved = await getInterviewReport(input);
    const repeated = await generateInterviewReport(input);

    assert.deepEqual(retrieved, report);
    assert.deepEqual(repeated, report);

    const afterRepeat = await findInterviewSessionById(userId, sessionId);

    assert.equal(
      afterRepeat?.report?.generatedAt.toISOString(),
      stored.report.generatedAt.toISOString(),
    );

    console.log(
      JSON.stringify(
        {
          success: true,
          operation: 'interview_report_service',
          provider: stored.report.generationMetadata.provider,
          model: stored.report.generationMetadata.model,
          durationMs,
          usage: stored.report.generationMetadata.usage,
          report,
          persistenceVerified: true,
          retrievalVerified: true,
          repeatResultVerified: true,
        },
        null,
        2,
      ),
    );

    console.log('\nInterview report service smoke test passed');
  } catch (error) {
    if (error instanceof AppError) {
      console.error(
        JSON.stringify(
          {
            success: false,
            operation: 'interview_report_service',
            error: {
              code: error.code,
              statusCode: error.statusCode,
              message: error.message,
            },
          },
          null,
          2,
        ),
      );
    } else {
      console.error('Interview report service smoke test failed unexpectedly');
    }

    process.exitCode = 1;
  } finally {
    if (sessionId) {
      try {
        const deleted = await InterviewSessionModel.deleteOne({
          _id: new Types.ObjectId(sessionId),
          userId: new Types.ObjectId(userId),
        });

        assert.equal(deleted.deletedCount, 1);

        console.log('\nTemporary smoke-test interview removed');
      } catch {
        console.error('Unable to remove temporary smoke-test interview:', sessionId);
        process.exitCode = 1;
      }
    }

    await mongoose.disconnect();

    console.log('\nMongoDB disconnected');
  }
}

await main();

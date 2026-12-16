import mongoose from 'mongoose';

import { env } from '../src/config/env.js';

import { AppError } from '../src/shared/errors/app-error.js';

import {
  generateInterviewQuestion,
  evaluateInterviewAnswer,
  generateAdaptiveInterviewQuestion,
  generateInterviewReport,
} from '../src/modules/interview/interview.generation.js';

import type { InterviewPromptContext } from '../src/modules/interview/interview.prompts.js';

import type { LLMStructuredGenerationResult } from '../src/integrations/llm/llm.types.js';

const context: InterviewPromptContext = {
  technology: 'React',
  experienceYears: 3,
  difficulty: 'intermediate',
  interviewType: 'technical',
};

function printResult<TData>(
  operation: string,
  result: LLMStructuredGenerationResult<TData>,
  startedAt: number,
): void {
  console.log(
    JSON.stringify(
      {
        success: true,
        operation,
        provider: result.provider,
        model: result.model,
        durationMs: Date.now() - startedAt,
        usage: result.usage,
        data: result.data,
      },
      null,
      2,
    ),
  );
}

async function main(): Promise<void> {
  const smokeTestStartedAt = Date.now();

  let currentOperation = 'initialization';

  try {
    if (!env.MONGODB_URI) {
      throw new AppError(
        'MONGODB_NOT_CONFIGURED',
        503,
        'MongoDB connection is required for the smoke test',
      );
    }

    console.log('\nStarting interview structured generation smoke test');

    console.log(
      JSON.stringify(
        {
          provider: env.LLM_PROVIDER,
          model: env.GEMINI_MODEL,
          plannedGenerationCalls: 4,
          context,
        },
        null,
        2,
      ),
    );

    currentOperation = 'mongodb_connection';

    await mongoose.connect(env.MONGODB_URI, {
      dbName: env.MONGODB_DB_NAME,
      serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    });

    console.log('\nMongoDB connected successfully');

    // Step 1: Initial question generation

    currentOperation = 'initial_question';

    console.log('\nStep 1: Generating initial question');

    const questionStartedAt = Date.now();

    const questionResult = await generateInterviewQuestion({
      ...context,
      focusTopic: 'React useEffect',
    });

    printResult(currentOperation, questionResult, questionStartedAt);

    // Step 2: Candidate answer evaluation

    currentOperation = 'answer_evaluation';

    console.log('\nStep 2: Evaluating candidate answer');

    const candidateAnswer =
      'useEffect synchronizes a React component with external systems. ' +
      'The dependency array determines when the effect runs again. ' +
      'A cleanup function can remove subscriptions or event listeners.';

    const evaluationStartedAt = Date.now();

    const evaluationResult = await evaluateInterviewAnswer({
      ...context,
      question: questionResult.data.question,
      expectedAnswer: questionResult.data.expectedAnswer,
      keyPoints: questionResult.data.keyPoints,
      candidateAnswer,
    });

    printResult(currentOperation, evaluationResult, evaluationStartedAt);

    // Step 3: Adaptive question generation

    currentOperation = 'adaptive_question';

    console.log('\nStep 3: Generating adaptive question');

    const adaptiveStartedAt = Date.now();

    const weakTopics = evaluationResult.data.score < 8 ? [questionResult.data.topic] : [];

    const adaptiveResult = await generateAdaptiveInterviewQuestion({
      ...context,
      previousQuestion: questionResult.data.question,
      previousQuestions: [questionResult.data.question],
      previousScore: evaluationResult.data.score,
      weakTopics,
    });

    printResult(currentOperation, adaptiveResult, adaptiveStartedAt);

    // Step 4: Interview report generation
    // Simulate skipping the second question.

    currentOperation = 'interview_report';

    console.log('\nStep 4: Generating interview report');

    const totalQuestions = 2;
    const answeredQuestions = 1;
    const skippedQuestions = 1;

    const totalPossibleScore = questionResult.data.maxScore + adaptiveResult.data.maxScore;

    const overallScore = (evaluationResult.data.score / totalPossibleScore) * 100;

    const reportStartedAt = Date.now();

    const reportResult = await generateInterviewReport({
      ...context,
      totalQuestions,
      answeredQuestions,
      skippedQuestions,
      overallScore,
      evaluations: [
        {
          topic: questionResult.data.topic,
          score: evaluationResult.data.score,
          feedback: evaluationResult.data.feedback,
        },
      ],
    });

    printResult(currentOperation, reportResult, reportStartedAt);

    // Final smoke test summary

    const results = [questionResult, evaluationResult, adaptiveResult, reportResult];

    const totalInputTokens = results.reduce(
      (total, result) => total + (result.usage.inputTokens ?? 0),
      0,
    );

    const totalOutputTokens = results.reduce(
      (total, result) => total + (result.usage.outputTokens ?? 0),
      0,
    );

    const totalTokens = results.reduce(
      (total, result) => total + (result.usage.totalTokens ?? 0),
      0,
    );

    const usageMetadataComplete = results.every(
      (result) =>
        result.usage.inputTokens !== null &&
        result.usage.outputTokens !== null &&
        result.usage.totalTokens !== null,
    );

    console.log('\nInterview smoke test summary');

    console.log(
      JSON.stringify(
        {
          success: true,
          completedOperations: 4,
          provider: env.LLM_PROVIDER,
          model: env.GEMINI_MODEL,
          durationMs: Date.now() - smokeTestStartedAt,
          interview: {
            totalQuestions,
            answeredQuestions,
            skippedQuestions,
            overallScore,
          },
          usage: {
            inputTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            totalTokens,
            metadataComplete: usageMetadataComplete,
          },
        },
        null,
        2,
      ),
    );

    console.log('\nAll interview generation operations passed');
  } catch (error) {
    if (error instanceof AppError) {
      console.error(
        JSON.stringify(
          {
            success: false,
            operation: currentOperation,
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
      console.error(
        JSON.stringify(
          {
            success: false,
            operation: currentOperation,
            error: {
              code: 'SMOKE_TEST_FAILED',
              message: 'Interview smoke test failed unexpectedly',
            },
          },
          null,
          2,
        ),
      );
    }

    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();

    console.log('\nMongoDB disconnected');
  }
}

await main();

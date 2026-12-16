import mongoose from 'mongoose';

import { env } from '../src/config/env.js';

import { AppError } from '../src/shared/errors/app-error.js';

import { generateInterviewReport } from '../src/modules/interview/interview.generation.js';

async function main(): Promise<void> {
  try {
    if (!env.MONGODB_URI) {
      throw new AppError('MONGODB_NOT_CONFIGURED', 503, 'MongoDB connection is required');
    }

    await mongoose.connect(env.MONGODB_URI, {
      dbName: env.MONGODB_DB_NAME,
      serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    });

    console.log('MongoDB connected successfully');

    console.log('\nStarting targeted interview report smoke test');

    const totalQuestions = 2;
    const answeredQuestions = 1;
    const skippedQuestions = 1;
    const earnedScore = 4;
    const totalPossibleScore = 20;

    const overallScore = (earnedScore / totalPossibleScore) * 100;

    const startedAt = Date.now();

    const result = await generateInterviewReport({
      technology: 'React',
      experienceYears: 3,
      difficulty: 'intermediate',
      interviewType: 'technical',
      totalQuestions,
      answeredQuestions,
      skippedQuestions,
      overallScore,
      evaluations: [
        {
          topic: 'React useEffect',
          score: earnedScore,
          feedback:
            'Correctly identified the general purpose of useEffect and the role of the dependency array, but did not explain the difference between omitting the dependency array and passing an empty array.',
        },
      ],
    });

    console.log(
      JSON.stringify(
        {
          success: true,
          operation: 'interview_report',
          provider: result.provider,
          model: result.model,
          durationMs: Date.now() - startedAt,
          overallScore,
          usage: result.usage,
          data: result.data,
        },
        null,
        2,
      ),
    );

    console.log('\nInterview report smoke test passed');
  } catch (error) {
    if (error instanceof AppError) {
      console.error(
        JSON.stringify(
          {
            success: false,
            operation: 'interview_report',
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
      console.error('Interview report smoke test failed unexpectedly');
    }

    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();

    console.log('\nMongoDB disconnected');
  }
}

await main();

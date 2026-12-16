import { z } from 'zod';

import { AppError } from '../../shared/errors/app-error.js';

import {
  interviewDifficultySchema,
  interviewTypeSchema,
  interviewScoreSchema,
} from './interview.schema.js';

import type { InterviewQuestion } from './interview.schema.js';

export const interviewContextSchema = z.strictObject({
  technology: z.string().trim().min(1).max(100),

  experienceYears: z.number().min(0).max(50),

  difficulty: interviewDifficultySchema,

  interviewType: interviewTypeSchema,
});

export const questionPromptInputSchema = interviewContextSchema.extend({
  previousQuestions: z.array(z.string().trim().min(1).max(2000)).max(10).optional(),

  focusTopic: z.string().trim().min(1).max(100).optional(),
});

export const answerEvaluationPromptInputSchema = interviewContextSchema.extend({
  question: z.string().trim().min(10).max(2000),

  expectedAnswer: z.string().trim().min(10).max(5000),

  keyPoints: z.array(z.string().trim().min(1).max(500)).min(2).max(5),

  candidateAnswer: z.string().max(10000).trim(),
});

export const adaptiveQuestionPromptInputSchema = questionPromptInputSchema.extend({
  previousQuestion: z.string().trim().min(10).max(2000),

  previousScore: interviewScoreSchema,

  weakTopics: z.array(z.string().trim().min(1).max(100)).max(10),
});

export const interviewReportPromptInputSchema = interviewContextSchema
  .extend({
    totalQuestions: z.number().int().min(1).max(10),

    answeredQuestions: z.number().int().min(0).max(10),

    skippedQuestions: z.number().int().min(0).max(10),

    overallScore: z.number().min(0).max(100),

    evaluations: z
      .array(
        z.strictObject({
          topic: z.string().trim().min(1).max(100),

          score: interviewScoreSchema,

          feedback: z.string().trim().min(1).max(3000),
        }),
      )
      .max(10),
  })
  .refine(
    (input) =>
      input.answeredQuestions + input.skippedQuestions === input.totalQuestions &&
      input.evaluations.length === input.answeredQuestions,
    {
      error: 'Invalid interview question counts',
    },
  );

export function validateInterviewPromptInput<TSchema extends z.ZodType>(
  schema: TSchema,
  input: unknown,
): z.output<TSchema> {
  const result = schema.safeParse(input);

  if (!result.success) {
    throw new AppError('INTERVIEW_INVALID_PROMPT_CONTEXT', 400, 'Invalid interview prompt context');
  }

  return result.data;
}

function normalizeQuestion(question: string): string {
  return question
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function assertQuestionSafeguards(
  question: InterviewQuestion,
  context: z.output<typeof questionPromptInputSchema>,
): void {
  if (question.difficulty !== context.difficulty) {
    throw new AppError(
      'INTERVIEW_DIFFICULTY_MISMATCH',
      502,
      'Generated question does not match the configured difficulty',
    );
  }

  const normalizedQuestion = normalizeQuestion(question.question);

  if (!normalizedQuestion) {
    throw new AppError(
      'INTERVIEW_INVALID_QUESTION',
      502,
      'AI provider returned an invalid interview question',
    );
  }

  const isDuplicate = (context.previousQuestions ?? []).some(
    (previousQuestion) => normalizeQuestion(previousQuestion) === normalizedQuestion,
  );

  if (isDuplicate) {
    throw new AppError(
      'INTERVIEW_DUPLICATE_QUESTION',
      502,
      'AI provider returned a duplicate interview question',
    );
  }
}

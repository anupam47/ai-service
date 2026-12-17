import { z } from 'zod';

import { INTERVIEW_LIMITS, INTERVIEW_SESSION_STATUSES } from './interview.constants.js';

import { interviewDifficultySchema, interviewTypeSchema } from './interview.schema.js';

const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid identifier');

const emptyObjectSchema = z.strictObject({});

const sessionParamsSchema = z.strictObject({
  id: objectIdSchema,
});

const paginationIntegerSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER));

const questionReferenceSchema = z.strictObject({
  questionId: objectIdSchema,
});

// Start interview

export const startInterviewBodySchema = z.strictObject({
  technology: z.string().trim().min(1).max(INTERVIEW_LIMITS.MAX_TECHNOLOGY_LENGTH),

  experienceYears: z
    .number()
    .min(INTERVIEW_LIMITS.MIN_EXPERIENCE_YEARS)
    .max(INTERVIEW_LIMITS.MAX_EXPERIENCE_YEARS),

  difficulty: interviewDifficultySchema,

  interviewType: interviewTypeSchema,

  totalQuestions: z
    .number()
    .int()
    .min(INTERVIEW_LIMITS.MIN_QUESTIONS)
    .max(INTERVIEW_LIMITS.MAX_QUESTIONS)
    .default(INTERVIEW_LIMITS.DEFAULT_QUESTIONS),
});

export const startInterviewRequestSchema = z.strictObject({
  body: startInterviewBodySchema,
  params: emptyObjectSchema,
  query: emptyObjectSchema,
});

// Interview history

export const interviewHistoryQuerySchema = z
  .strictObject({
    page: paginationIntegerSchema.default(1),

    limit: paginationIntegerSchema.pipe(z.number().max(50)).default(10),

    status: z.enum(INTERVIEW_SESSION_STATUSES).optional(),
  })
  .refine(({ page, limit }) => Number.isSafeInteger((page - 1) * limit), {
    path: ['page'],
    error: 'Invalid pagination range',
  });

export const interviewHistoryRequestSchema = z.strictObject({
  body: emptyObjectSchema.optional(),
  params: emptyObjectSchema,
  query: interviewHistoryQuerySchema,
});

// Active interviews

export const activeInterviewsQuerySchema = z.strictObject({
  limit: paginationIntegerSchema.pipe(z.number().max(50)).default(10),
});

export const activeInterviewsRequestSchema = z.strictObject({
  body: emptyObjectSchema.optional(),
  params: emptyObjectSchema,
  query: activeInterviewsQuerySchema,
});

// Retrieve interview

export const getInterviewRequestSchema = z.strictObject({
  body: emptyObjectSchema.optional(),
  params: sessionParamsSchema,
  query: emptyObjectSchema,
});

// Submit answer

export const submitInterviewAnswerBodySchema = z.strictObject({
  questionId: objectIdSchema,

  candidateAnswer: z.string().max(INTERVIEW_LIMITS.MAX_CANDIDATE_ANSWER_LENGTH).trim().min(1),
});

export const submitInterviewAnswerRequestSchema = z.strictObject({
  body: submitInterviewAnswerBodySchema,
  params: sessionParamsSchema,
  query: emptyObjectSchema,
});

// Skip question

export const skipInterviewQuestionRequestSchema = z.strictObject({
  body: questionReferenceSchema,
  params: sessionParamsSchema,
  query: emptyObjectSchema,
});

// Generate next question

export const nextInterviewQuestionRequestSchema = z.strictObject({
  body: z.strictObject({
    previousQuestionId: objectIdSchema,
  }),
  params: sessionParamsSchema,
  query: emptyObjectSchema,
});

// Complete interview

export const completeInterviewRequestSchema = z.strictObject({
  body: emptyObjectSchema.optional(),
  params: sessionParamsSchema,
  query: emptyObjectSchema,
});

// Abandon interview

export const abandonInterviewRequestSchema = z.strictObject({
  body: emptyObjectSchema.optional(),
  params: sessionParamsSchema,
  query: emptyObjectSchema,
});

// Retrieve report

export const getInterviewReportRequestSchema = z.strictObject({
  body: emptyObjectSchema.optional(),
  params: sessionParamsSchema,
  query: emptyObjectSchema,
});

// Generate report (same strict session-only request contract as retrieval)

export const generateInterviewReportRequestSchema = getInterviewReportRequestSchema;

// Inferred request types

export type StartInterviewRequest = z.infer<typeof startInterviewRequestSchema>;

export type InterviewHistoryRequest = z.infer<typeof interviewHistoryRequestSchema>;

export type ActiveInterviewsRequest = z.infer<typeof activeInterviewsRequestSchema>;

export type GetInterviewRequest = z.infer<typeof getInterviewRequestSchema>;

export type SubmitInterviewAnswerRequest = z.infer<typeof submitInterviewAnswerRequestSchema>;

export type SkipInterviewQuestionRequest = z.infer<typeof skipInterviewQuestionRequestSchema>;

export type NextInterviewQuestionRequest = z.infer<typeof nextInterviewQuestionRequestSchema>;

export type CompleteInterviewRequest = z.infer<typeof completeInterviewRequestSchema>;

export type AbandonInterviewRequest = z.infer<typeof abandonInterviewRequestSchema>;

export type GetInterviewReportRequest = z.infer<typeof getInterviewReportRequestSchema>;

export type GenerateInterviewReportRequest = z.infer<typeof generateInterviewReportRequestSchema>;

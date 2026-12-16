import { z } from 'zod';

export const interviewDifficultySchema = z.enum(['beginner', 'intermediate', 'advanced']);

export const interviewTypeSchema = z.enum(['technical', 'conceptual', 'scenario-based', 'mixed']);

export const interviewScoreSchema = z.number().int().min(0).max(10);

export const interviewQuestionSchema = z.strictObject({
  question: z.string().trim().min(10).max(2000),

  topic: z.string().trim().min(1).max(100),

  difficulty: interviewDifficultySchema,

  expectedAnswer: z.string().trim().min(10).max(5000),

  keyPoints: z.array(z.string().trim().min(1).max(500)).min(2).max(5),

  maxScore: z.literal(10),
});

export const interviewEvaluationSchema = z.strictObject({
  score: interviewScoreSchema,

  feedback: z.string().trim().min(1).max(3000),

  strengths: z.array(z.string().trim().min(1).max(500)).max(5),

  missingKeyPoints: z.array(z.string().trim().min(1).max(500)).max(5),

  improvedAnswer: z.string().trim().min(1).max(5000),
});

export const interviewAdaptiveQuestionSchema = interviewQuestionSchema;

export const interviewReportSchema = z.strictObject({
  summary: z.string().trim().min(1).max(3000),

  strengths: z.array(z.string().trim().min(1).max(500)).max(10),

  weaknesses: z.array(z.string().trim().min(1).max(500)).max(10),

  recommendations: z.array(z.string().trim().min(1).max(1000)).min(1).max(10),
});

export type InterviewQuestion = z.infer<typeof interviewQuestionSchema>;

export type InterviewEvaluation = z.infer<typeof interviewEvaluationSchema>;

export type InterviewAdaptiveQuestion = z.infer<typeof interviewAdaptiveQuestionSchema>;

export type InterviewReport = z.infer<typeof interviewReportSchema>;

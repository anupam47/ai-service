import { model, Schema } from 'mongoose';

import { registerInterviewIndexes } from './interview.indexes.js';
import { registerInterviewMiddleware } from './interview.middleware.js';

import {
  INTERVIEW_COLLECTION_NAME,
  INTERVIEW_DEFAULTS,
  INTERVIEW_LIMITS,
  INTERVIEW_MODEL_NAME,
  INTERVIEW_QUESTION_STATUSES,
  INTERVIEW_SESSION_STATUSES,
} from './interview.constants.js';

import type {
  InterviewAIMetadata,
  InterviewConfig,
  InterviewQuestionDocument,
  InterviewReportDocument,
  InterviewSession,
  InterviewTopicPerformance,
} from './interview.types.js';

import type { InterviewEvaluation } from './interview.schema.js';

import type { LLMTokenUsage } from '../../integrations/llm/llm.types.js';

const LIMITS = INTERVIEW_LIMITS;

const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'] as const;

const INTERVIEW_TYPES = ['technical', 'conceptual', 'scenario-based', 'mixed'] as const;

function isInteger(value: number): boolean {
  return Number.isInteger(value);
}

function isNullableNonNegativeInteger(value: number | null): boolean {
  return value === null || (Number.isSafeInteger(value) && value >= 0);
}

/* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment -- Mongoose schema definitions support plain object literals. */

// Interview configuration

export const interviewConfigSchema = new Schema<InterviewConfig>(
  {
    technology: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: LIMITS.MAX_TECHNOLOGY_LENGTH,
    },

    experienceYears: {
      type: Number,
      required: true,
      min: LIMITS.MIN_EXPERIENCE_YEARS,
      max: LIMITS.MAX_EXPERIENCE_YEARS,
    },

    difficulty: {
      type: String,
      required: true,
      enum: DIFFICULTIES,
    },

    interviewType: {
      type: String,
      required: true,
      enum: INTERVIEW_TYPES,
    },

    totalQuestions: {
      type: Number,
      required: true,
      default: LIMITS.DEFAULT_QUESTIONS,
      min: LIMITS.MIN_QUESTIONS,
      max: LIMITS.MAX_QUESTIONS,
      validate: {
        validator: isInteger,
        message: 'Total questions must be an integer',
      },
    },
  },
  {
    _id: false,
    strict: 'throw',
  },
);

// LLM token usage

export const interviewTokenUsageSchema = new Schema<LLMTokenUsage>(
  {
    inputTokens: {
      type: Number,
      default: null,
      validate: {
        validator: isNullableNonNegativeInteger,
        message: 'Invalid input token count',
      },
    },

    outputTokens: {
      type: Number,
      default: null,
      validate: {
        validator: isNullableNonNegativeInteger,
        message: 'Invalid output token count',
      },
    },

    totalTokens: {
      type: Number,
      default: null,
      validate: {
        validator: isNullableNonNegativeInteger,
        message: 'Invalid total token count',
      },
    },
  },
  {
    _id: false,
    strict: 'throw',
  },
);

// AI generation metadata

export const interviewAIMetadataSchema = new Schema<InterviewAIMetadata>(
  {
    provider: {
      type: String,
      required: true,
      enum: ['gemini'],
    },

    model: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    promptVersion: {
      type: String,
      required: true,
      trim: true,
      maxlength: 50,
    },

    usage: {
      type: interviewTokenUsageSchema,
      required: true,
    },

    durationMs: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: isInteger,
        message: 'Duration must be an integer',
      },
    },

    generatedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    _id: false,
    strict: 'throw',
  },
);

// Answer evaluation

export const interviewEvaluationSchema = new Schema<InterviewEvaluation>(
  {
    score: {
      type: Number,
      required: true,
      min: LIMITS.MIN_QUESTION_SCORE,
      max: LIMITS.MAX_QUESTION_SCORE,
      validate: {
        validator: isInteger,
        message: 'Evaluation score must be an integer',
      },
    },

    feedback: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: LIMITS.MAX_FEEDBACK_LENGTH,
    },

    strengths: {
      type: [
        {
          type: String,
          required: true,
          trim: true,
          minlength: 1,
          maxlength: LIMITS.MAX_EVALUATION_ITEM_LENGTH,
        },
      ],
      default: [],
      validate: {
        validator: (value: string[]) => value.length <= LIMITS.MAX_EVALUATION_STRENGTHS,
        message: 'Too many evaluation strengths',
      },
    },

    missingKeyPoints: {
      type: [
        {
          type: String,
          required: true,
          trim: true,
          minlength: 1,
          maxlength: LIMITS.MAX_EVALUATION_ITEM_LENGTH,
        },
      ],
      default: [],
      validate: {
        validator: (value: string[]) => value.length <= LIMITS.MAX_MISSING_KEY_POINTS,
        message: 'Too many missing key points',
      },
    },

    improvedAnswer: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: LIMITS.MAX_IMPROVED_ANSWER_LENGTH,
    },
  },
  {
    _id: false,
    strict: 'throw',
  },
);

// Embedded interview question

export const interviewQuestionSchema = new Schema<InterviewQuestionDocument>(
  {
    questionNumber: {
      type: Number,
      required: true,
      min: LIMITS.MIN_QUESTIONS,
      max: LIMITS.MAX_QUESTIONS,
      validate: {
        validator: isInteger,
        message: 'Question number must be an integer',
      },
    },

    question: {
      type: String,
      required: true,
      trim: true,
      minlength: LIMITS.MIN_QUESTION_LENGTH,
      maxlength: LIMITS.MAX_QUESTION_LENGTH,
    },

    topic: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: LIMITS.MAX_TOPIC_LENGTH,
    },

    difficulty: {
      type: String,
      required: true,
      enum: DIFFICULTIES,
    },

    expectedAnswer: {
      type: String,
      required: true,
      trim: true,
      minlength: LIMITS.MIN_EXPECTED_ANSWER_LENGTH,
      maxlength: LIMITS.MAX_EXPECTED_ANSWER_LENGTH,
    },

    keyPoints: {
      type: [
        {
          type: String,
          required: true,
          trim: true,
          minlength: 1,
          maxlength: LIMITS.MAX_KEY_POINT_LENGTH,
        },
      ],
      required: true,
      validate: {
        validator: (value: string[]) =>
          value.length >= LIMITS.MIN_KEY_POINTS && value.length <= LIMITS.MAX_KEY_POINTS,
        message: 'Invalid number of key points',
      },
    },

    maxScore: {
      type: Number,
      required: true,
      default: LIMITS.MAX_QUESTION_SCORE,
      enum: [LIMITS.MAX_QUESTION_SCORE],
    },

    status: {
      type: String,
      required: true,
      enum: INTERVIEW_QUESTION_STATUSES,
      default: INTERVIEW_DEFAULTS.QUESTION_STATUS,
    },

    candidateAnswer: {
      type: String,
      trim: true,
      maxlength: LIMITS.MAX_CANDIDATE_ANSWER_LENGTH,
    },

    evaluation: {
      type: interviewEvaluationSchema,
      default: undefined,
    },

    generationMetadata: {
      type: interviewAIMetadataSchema,
      required: true,
    },

    evaluationMetadata: {
      type: interviewAIMetadataSchema,
      default: undefined,
    },

    generatedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },

    answeredAt: {
      type: Date,
    },

    skippedAt: {
      type: Date,
    },
  },
  {
    _id: true,
    strict: 'throw',
  },
);

// Topic-wise performance

export const interviewTopicPerformanceSchema = new Schema<InterviewTopicPerformance>(
  {
    topic: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: LIMITS.MAX_TOPIC_LENGTH,
    },

    totalQuestions: {
      type: Number,
      required: true,
      min: LIMITS.MIN_QUESTIONS,
      max: LIMITS.MAX_QUESTIONS,
      validate: {
        validator: isInteger,
        message: 'Total questions must be an integer',
      },
    },

    answeredQuestions: {
      type: Number,
      required: true,
      min: 0,
      max: LIMITS.MAX_QUESTIONS,
      validate: {
        validator: isInteger,
        message: 'Answered questions must be an integer',
      },
    },

    skippedQuestions: {
      type: Number,
      required: true,
      min: 0,
      max: LIMITS.MAX_QUESTIONS,
      validate: {
        validator: isInteger,
        message: 'Skipped questions must be an integer',
      },
    },

    earnedScore: {
      type: Number,
      required: true,
      min: 0,
      max: LIMITS.MAX_QUESTIONS * LIMITS.MAX_QUESTION_SCORE,
      validate: {
        validator: isInteger,
        message: 'Earned score must be an integer',
      },
    },

    maximumScore: {
      type: Number,
      required: true,
      min: LIMITS.MAX_QUESTION_SCORE,
      max: LIMITS.MAX_QUESTIONS * LIMITS.MAX_QUESTION_SCORE,
      validate: {
        validator: isInteger,
        message: 'Maximum score must be an integer',
      },
    },

    percentage: {
      type: Number,
      required: true,
      min: LIMITS.MIN_OVERALL_SCORE,
      max: LIMITS.MAX_OVERALL_SCORE,
    },
  },
  {
    _id: false,
    strict: 'throw',
  },
);

// Interview performance report

export const interviewReportSchema = new Schema<InterviewReportDocument>(
  {
    totalQuestions: {
      type: Number,
      required: true,
      min: LIMITS.MIN_QUESTIONS,
      max: LIMITS.MAX_QUESTIONS,
      validate: {
        validator: isInteger,
        message: 'Total questions must be an integer',
      },
    },

    answeredQuestions: {
      type: Number,
      required: true,
      min: 0,
      max: LIMITS.MAX_QUESTIONS,
      validate: {
        validator: isInteger,
        message: 'Answered questions must be an integer',
      },
    },

    skippedQuestions: {
      type: Number,
      required: true,
      min: 0,
      max: LIMITS.MAX_QUESTIONS,
      validate: {
        validator: isInteger,
        message: 'Skipped questions must be an integer',
      },
    },

    earnedScore: {
      type: Number,
      required: true,
      min: 0,
      max: LIMITS.MAX_QUESTIONS * LIMITS.MAX_QUESTION_SCORE,
      validate: {
        validator: isInteger,
        message: 'Earned score must be an integer',
      },
    },

    maximumScore: {
      type: Number,
      required: true,
      min: LIMITS.MAX_QUESTION_SCORE,
      max: LIMITS.MAX_QUESTIONS * LIMITS.MAX_QUESTION_SCORE,
      validate: {
        validator: isInteger,
        message: 'Maximum score must be an integer',
      },
    },

    overallScore: {
      type: Number,
      required: true,
      min: LIMITS.MIN_OVERALL_SCORE,
      max: LIMITS.MAX_OVERALL_SCORE,
    },

    topicPerformance: {
      type: [interviewTopicPerformanceSchema],
      required: true,
      validate: {
        validator: (value: InterviewTopicPerformance[]) =>
          value.length >= LIMITS.MIN_QUESTIONS && value.length <= LIMITS.MAX_QUESTIONS,
        message: 'Invalid number of performance topics',
      },
    },

    summary: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: LIMITS.MAX_REPORT_SUMMARY_LENGTH,
    },

    strengths: {
      type: [
        {
          type: String,
          required: true,
          trim: true,
          minlength: 1,
          maxlength: LIMITS.MAX_REPORT_ITEM_LENGTH,
        },
      ],
      default: [],
      validate: {
        validator: (value: string[]) => value.length <= LIMITS.MAX_REPORT_STRENGTHS,
        message: 'Too many report strengths',
      },
    },

    weaknesses: {
      type: [
        {
          type: String,
          required: true,
          trim: true,
          minlength: 1,
          maxlength: LIMITS.MAX_REPORT_ITEM_LENGTH,
        },
      ],
      default: [],
      validate: {
        validator: (value: string[]) => value.length <= LIMITS.MAX_REPORT_WEAKNESSES,
        message: 'Too many report weaknesses',
      },
    },

    recommendations: {
      type: [
        {
          type: String,
          required: true,
          trim: true,
          minlength: 1,
          maxlength: LIMITS.MAX_RECOMMENDATION_LENGTH,
        },
      ],
      required: true,
      validate: {
        validator: (value: string[]) =>
          value.length >= LIMITS.MIN_REPORT_RECOMMENDATIONS &&
          value.length <= LIMITS.MAX_REPORT_RECOMMENDATIONS,
        message: 'Invalid number of recommendations',
      },
    },

    generationMetadata: {
      type: interviewAIMetadataSchema,
      required: true,
    },

    generatedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    _id: false,
    strict: 'throw',
  },
);

// Main interview session schema

export const interviewSessionSchema = new Schema<InterviewSession>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },

    config: {
      type: interviewConfigSchema,
      required: true,
      immutable: true,
    },

    status: {
      type: String,
      required: true,
      enum: INTERVIEW_SESSION_STATUSES,
      default: INTERVIEW_DEFAULTS.SESSION_STATUS,
    },

    currentQuestionIndex: {
      type: Number,
      required: true,
      default: INTERVIEW_DEFAULTS.CURRENT_QUESTION_INDEX,
      min: 0,
      max: LIMITS.MAX_QUESTIONS - 1,
      validate: {
        validator: isInteger,
        message: 'Current question index must be an integer',
      },
    },

    questions: {
      type: [interviewQuestionSchema],
      required: true,
      validate: {
        validator: (value: InterviewQuestionDocument[]) =>
          value.length >= LIMITS.MIN_QUESTIONS && value.length <= LIMITS.MAX_QUESTIONS,
        message: 'Invalid number of interview questions',
      },
    },

    report: {
      type: interviewReportSchema,
      default: undefined,
    },

    schemaVersion: {
      type: Number,
      required: true,
      default: function (this: { isNew: boolean }) {
        return this.isNew ? INTERVIEW_DEFAULTS.SCHEMA_VERSION : undefined;
      },
      immutable: true,
      min: 1,
      validate: {
        validator: isInteger,
        message: 'Schema version must be an integer',
      },
    },

    startedAt: {
      type: Date,
      required: true,
      immutable: true,
      default: Date.now,
    },

    completedAt: {
      type: Date,
    },
  },
  {
    collection: INTERVIEW_COLLECTION_NAME,
    timestamps: true,
    strict: 'throw',
    strictQuery: 'throw',
    versionKey: '__v',
    optimisticConcurrency: true,
  },
);

/* eslint-enable @typescript-eslint/no-unsafe-class-instance-assignment */

// Register database indexes
registerInterviewIndexes(interviewSessionSchema);

// Register validation middleware
registerInterviewMiddleware(interviewSessionSchema);

// Interview session model

export const InterviewSessionModel = model<InterviewSession>(
  INTERVIEW_MODEL_NAME,
  interviewSessionSchema,
);

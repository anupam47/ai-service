import type { Types } from 'mongoose';

import type { LLMProviderName, LLMTokenUsage } from '../../integrations/llm/llm.types.js';

import type {
  INTERVIEW_SESSION_STATUSES,
  INTERVIEW_QUESTION_STATUSES,
} from './interview.constants.js';

import type { InterviewPromptContext } from './interview.prompts.js';

import type {
  InterviewQuestion,
  InterviewEvaluation,
  InterviewReport,
} from './interview.schema.js';

export type InterviewSessionStatus = (typeof INTERVIEW_SESSION_STATUSES)[number];

export type InterviewQuestionStatus = (typeof INTERVIEW_QUESTION_STATUSES)[number];

export interface InterviewConfig extends InterviewPromptContext {
  totalQuestions: number;
}

export interface InterviewAIMetadata {
  provider: LLMProviderName;
  model: string;
  promptVersion: string;
  usage: LLMTokenUsage;
  durationMs: number;
  generatedAt: Date;
}

export interface InterviewQuestionDocument extends InterviewQuestion {
  _id: Types.ObjectId;

  questionNumber: number;
  status: InterviewQuestionStatus;

  candidateAnswer?: string;
  evaluation?: InterviewEvaluation;

  generationMetadata: InterviewAIMetadata;
  evaluationMetadata?: InterviewAIMetadata;

  generatedAt: Date;
  answeredAt?: Date;
  skippedAt?: Date;
}

export interface InterviewTopicPerformance {
  topic: string;

  totalQuestions: number;
  answeredQuestions: number;
  skippedQuestions: number;

  earnedScore: number;
  maximumScore: number;
  percentage: number;
}

export interface InterviewReportDocument extends InterviewReport {
  totalQuestions: number;
  answeredQuestions: number;
  skippedQuestions: number;

  earnedScore: number;
  maximumScore: number;
  overallScore: number;

  topicPerformance: InterviewTopicPerformance[];

  generationMetadata: InterviewAIMetadata;

  generatedAt: Date;
}

export interface InterviewSession {
  _id: Types.ObjectId;

  userId: Types.ObjectId;

  config: InterviewConfig;

  status: InterviewSessionStatus;

  currentQuestionIndex: number;

  questions: InterviewQuestionDocument[];

  report?: InterviewReportDocument;

  schemaVersion: number;

  startedAt: Date;
  completedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}

// Read-only shape used by history and active interview queries.
// A full InterviewSession is structurally compatible with this subset.
export type InterviewSessionSummarySource = Pick<
  InterviewSession,
  '_id' | 'userId' | 'config' | 'status' | 'startedAt' | 'completedAt' | 'createdAt' | 'updatedAt'
> & {
  questions: Pick<InterviewQuestionDocument, 'status'>[];
  report?: Pick<InterviewReportDocument, 'overallScore'>;
};

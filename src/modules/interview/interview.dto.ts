import type { InterviewDifficulty, InterviewType } from './interview.prompts.js';

import type { InterviewQuestionStatus, InterviewSessionStatus } from './interview.types.js';

export interface InterviewConfigDto {
  technology: string;
  experienceYears: number;
  difficulty: InterviewDifficulty;
  interviewType: InterviewType;
  totalQuestions: number;
}

export interface InterviewEvaluationDto {
  score: number;
  feedback: string;
  strengths: string[];
  missingKeyPoints: string[];
  improvedAnswer: string;
}

export interface InterviewQuestionDto {
  id: string;
  questionNumber: number;
  question: string;
  topic: string;
  difficulty: InterviewDifficulty;
  maxScore: number;
  status: InterviewQuestionStatus;
  generatedAt: string;
  candidateAnswer?: string;
  expectedAnswer?: string;
  keyPoints?: string[];
  evaluation?: InterviewEvaluationDto;
  answeredAt?: string;
  skippedAt?: string;
}

export interface InterviewProgressDto {
  totalQuestions: number;
  generatedQuestions: number;
  answeredQuestions: number;
  skippedQuestions: number;
  resolvedQuestions: number;
  remainingQuestions: number;
  percentage: number;
}

export interface InterviewTopicPerformanceDto {
  topic: string;
  totalQuestions: number;
  answeredQuestions: number;
  skippedQuestions: number;
  earnedScore: number;
  maximumScore: number;
  percentage: number;
}

export interface InterviewReportDto {
  totalQuestions: number;
  answeredQuestions: number;
  skippedQuestions: number;
  earnedScore: number;
  maximumScore: number;
  overallScore: number;
  topicPerformance: InterviewTopicPerformanceDto[];
  summary: string;
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
  generatedAt: string;
}

export interface InterviewSessionSummaryDto {
  id: string;
  config: InterviewConfigDto;
  status: InterviewSessionStatus;
  progress: InterviewProgressDto;
  reportAvailable: boolean;
  overallScore?: number;
  startedAt: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InterviewSessionDto extends InterviewSessionSummaryDto {
  currentQuestionIndex: number;
  questions: InterviewQuestionDto[];
  report?: InterviewReportDto;
}

export interface InterviewPaginationDto {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface InterviewHistoryDto {
  sessions: InterviewSessionSummaryDto[];
  pagination: InterviewPaginationDto;
}

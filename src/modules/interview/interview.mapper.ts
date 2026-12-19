import type {
  InterviewConfigDto,
  InterviewEvaluationDto,
  InterviewHistoryDto,
  InterviewProgressDto,
  InterviewQuestionDto,
  InterviewReportDto,
  InterviewSessionDto,
  InterviewSessionSummaryDto,
  InterviewTopicPerformanceDto,
} from './interview.dto.js';

import type { InterviewSessionPage } from './interview.repository.js';

import type { InterviewEvaluation } from './interview.schema.js';

import type {
  InterviewConfig,
  InterviewQuestionDocument,
  InterviewReportDocument,
  InterviewSession,
  InterviewSessionSummarySource,
  InterviewTopicPerformance,
} from './interview.types.js';

export function toInterviewConfigDto(config: InterviewConfig): InterviewConfigDto {
  return {
    technology: config.technology,
    experienceYears: config.experienceYears,
    difficulty: config.difficulty,
    interviewType: config.interviewType,
    totalQuestions: config.totalQuestions,
  };
}

export function toInterviewEvaluationDto(evaluation: InterviewEvaluation): InterviewEvaluationDto {
  return {
    score: evaluation.score,
    feedback: evaluation.feedback,
    strengths: [...evaluation.strengths],
    missingKeyPoints: [...evaluation.missingKeyPoints],
    improvedAnswer: evaluation.improvedAnswer,
  };
}

export function toInterviewQuestionDto(question: InterviewQuestionDocument): InterviewQuestionDto {
  const dto: InterviewQuestionDto = {
    id: question._id.toHexString(),
    questionNumber: question.questionNumber,
    question: question.question,
    topic: question.topic,
    difficulty: question.difficulty,
    maxScore: question.maxScore,
    status: question.status,
    generatedAt: question.generatedAt.toISOString(),
  };

  if (question.status === 'answered') {
    dto.expectedAnswer = question.expectedAnswer;
    dto.keyPoints = [...question.keyPoints];

    if (question.candidateAnswer !== undefined) {
      dto.candidateAnswer = question.candidateAnswer;
    }

    if (question.evaluation) {
      dto.evaluation = toInterviewEvaluationDto(question.evaluation);
    }

    if (question.answeredAt) {
      dto.answeredAt = question.answeredAt.toISOString();
    }
  }

  if (question.status === 'skipped') {
    dto.expectedAnswer = question.expectedAnswer;
    dto.keyPoints = [...question.keyPoints];

    if (question.skippedAt) {
      dto.skippedAt = question.skippedAt.toISOString();
    }
  }

  return dto;
}

export function toInterviewProgressDto(
  session: Pick<InterviewSessionSummarySource, 'config' | 'questions'>,
): InterviewProgressDto {
  const totalQuestions = session.config.totalQuestions;

  const generatedQuestions = session.questions.length;

  const answeredQuestions = session.questions.filter(
    (question) => question.status === 'answered',
  ).length;

  const skippedQuestions = session.questions.filter(
    (question) => question.status === 'skipped',
  ).length;

  const resolvedQuestions = answeredQuestions + skippedQuestions;

  const remainingQuestions = totalQuestions - resolvedQuestions;

  const percentage = Math.round((resolvedQuestions / totalQuestions) * 10000) / 100;

  return {
    totalQuestions,
    generatedQuestions,
    answeredQuestions,
    skippedQuestions,
    resolvedQuestions,
    remainingQuestions,
    percentage,
  };
}

export function toInterviewTopicPerformanceDto(
  performance: InterviewTopicPerformance,
): InterviewTopicPerformanceDto {
  return {
    topic: performance.topic,
    totalQuestions: performance.totalQuestions,
    answeredQuestions: performance.answeredQuestions,
    skippedQuestions: performance.skippedQuestions,
    earnedScore: performance.earnedScore,
    maximumScore: performance.maximumScore,
    percentage: performance.percentage,
  };
}

export function toInterviewReportDto(report: InterviewReportDocument): InterviewReportDto {
  return {
    totalQuestions: report.totalQuestions,
    answeredQuestions: report.answeredQuestions,
    skippedQuestions: report.skippedQuestions,
    earnedScore: report.earnedScore,
    maximumScore: report.maximumScore,
    overallScore: report.overallScore,
    topicPerformance: report.topicPerformance.map(toInterviewTopicPerformanceDto),
    summary: report.summary,
    strengths: [...report.strengths],
    weaknesses: [...report.weaknesses],
    recommendations: [...report.recommendations],
    generatedAt: report.generatedAt.toISOString(),
  };
}

export function toInterviewSessionSummaryDto(
  session: InterviewSessionSummarySource,
): InterviewSessionSummaryDto {
  const dto: InterviewSessionSummaryDto = {
    id: session._id.toHexString(),
    config: toInterviewConfigDto(session.config),
    status: session.status,
    progress: toInterviewProgressDto(session),
    reportAvailable: Boolean(session.report),
    startedAt: session.startedAt.toISOString(),
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };

  if (session.completedAt) {
    dto.completedAt = session.completedAt.toISOString();
  }

  if (session.report) {
    dto.overallScore = session.report.overallScore;
  }

  return dto;
}

export function toInterviewSessionDto(session: InterviewSession): InterviewSessionDto {
  const dto: InterviewSessionDto = {
    ...toInterviewSessionSummaryDto(session),
    currentQuestionIndex: session.currentQuestionIndex,
    questions: session.questions.map(toInterviewQuestionDto),
  };

  if (session.report) {
    dto.report = toInterviewReportDto(session.report);
  }

  return dto;
}

export function toInterviewHistoryDto(result: InterviewSessionPage): InterviewHistoryDto {
  return {
    sessions: result.sessions.map(toInterviewSessionSummaryDto),
    pagination: {
      page: result.pagination.page,
      limit: result.pagination.limit,
      total: result.pagination.total,
      totalPages: result.pagination.totalPages,
      hasNextPage: result.pagination.hasNextPage,
      hasPreviousPage: result.pagination.hasPreviousPage,
    },
  };
}

import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import {
  toInterviewConfigDto,
  toInterviewEvaluationDto,
  toInterviewQuestionDto,
  toInterviewProgressDto,
  toInterviewTopicPerformanceDto,
  toInterviewReportDto,
  toInterviewSessionSummaryDto,
  toInterviewSessionDto,
  toInterviewHistoryDto,
} from '../../src/modules/interview/interview.mapper.js';

import { InterviewSessionModel } from '../../src/modules/interview/interview.model.js';

import type { InterviewEvaluation } from '../../src/modules/interview/interview.schema.js';

import type {
  InterviewAIMetadata,
  InterviewConfig,
  InterviewQuestionDocument,
  InterviewReportDocument,
  InterviewSession,
  InterviewTopicPerformance,
} from '../../src/modules/interview/interview.types.js';

// Test fixtures

const sessionId = '507f1f77bcf86cd799439011';
const userId = '507f1f77bcf86cd799439012';
const questionId = '507f1f77bcf86cd799439013';

const startedAt = new Date('2026-01-01T10:00:00.000Z');
const generatedAt = new Date('2026-01-01T10:01:00.000Z');
const answeredAt = new Date('2026-01-01T10:02:00.000Z');
const skippedAt = new Date('2026-01-01T10:03:00.000Z');
const completedAt = new Date('2026-01-01T10:04:00.000Z');
const reportGeneratedAt = new Date('2026-01-01T10:05:00.000Z');

function createConfig(): InterviewConfig {
  return {
    technology: 'React',
    experienceYears: 3,
    difficulty: 'intermediate',
    interviewType: 'technical',
    totalQuestions: 5,
  };
}

function createMetadata(): InterviewAIMetadata {
  return {
    provider: 'gemini',
    model: 'internal-test-model',
    promptVersion: '1.0.0',
    usage: {
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
    },
    durationMs: 1200,
    generatedAt,
  };
}

function createEvaluation(): InterviewEvaluation {
  return {
    score: 8,
    feedback: 'Good understanding of React hooks.',
    strengths: ['External synchronization'],
    missingKeyPoints: ['Cleanup function'],
    improvedAnswer: 'useEffect supports synchronization and cleanup.',
  };
}

function createPendingQuestion(): InterviewQuestionDocument {
  return {
    _id: new Types.ObjectId(questionId),
    questionNumber: 1,
    question: 'Explain the purpose of React useEffect.',
    topic: 'React hooks',
    difficulty: 'intermediate',
    expectedAnswer: 'useEffect synchronizes external systems.',
    keyPoints: ['External synchronization', 'Dependency array'],
    maxScore: 10,
    status: 'pending',
    generationMetadata: createMetadata(),
    generatedAt,
  };
}

function createAnsweredQuestion(): InterviewQuestionDocument {
  return {
    ...createPendingQuestion(),
    status: 'answered',
    candidateAnswer: 'useEffect handles side effects.',
    evaluation: createEvaluation(),
    evaluationMetadata: createMetadata(),
    answeredAt,
  };
}

function createSkippedQuestion(): InterviewQuestionDocument {
  return {
    ...createPendingQuestion(),
    _id: new Types.ObjectId(),
    questionNumber: 2,
    status: 'skipped',
    skippedAt,
  };
}

function createTopicPerformance(): InterviewTopicPerformance {
  return {
    topic: 'React hooks',
    totalQuestions: 2,
    answeredQuestions: 1,
    skippedQuestions: 1,
    earnedScore: 8,
    maximumScore: 20,
    percentage: 40,
  };
}

function createReport(): InterviewReportDocument {
  return {
    totalQuestions: 2,
    answeredQuestions: 1,
    skippedQuestions: 1,
    earnedScore: 8,
    maximumScore: 20,
    overallScore: 40,
    topicPerformance: [createTopicPerformance()],
    summary: 'Further practice is recommended.',
    strengths: ['React fundamentals'],
    weaknesses: ['React lifecycle'],
    recommendations: ['Practice React hooks.'],
    generationMetadata: createMetadata(),
    generatedAt: reportGeneratedAt,
  };
}

function createSession(): InterviewSession {
  return {
    _id: new Types.ObjectId(sessionId),
    userId: new Types.ObjectId(userId),
    config: createConfig(),
    status: 'in_progress',
    currentQuestionIndex: 0,
    questions: [createPendingQuestion()],
    schemaVersion: 1,
    startedAt,
    createdAt: startedAt,
    updatedAt: generatedAt,
  };
}

function createCompletedSession(): InterviewSession {
  return {
    ...createSession(),
    config: {
      ...createConfig(),
      totalQuestions: 2,
    },
    status: 'completed',
    currentQuestionIndex: 1,
    questions: [createAnsweredQuestion(), createSkippedQuestion()],
    report: createReport(),
    completedAt,
    updatedAt: reportGeneratedAt,
  };
}

// Configuration DTO

describe('toInterviewConfigDto', () => {
  it('maps all public configuration fields', () => {
    const config = createConfig();

    expect(toInterviewConfigDto(config)).toEqual({
      technology: 'React',
      experienceYears: 3,
      difficulty: 'intermediate',
      interviewType: 'technical',
      totalQuestions: 5,
    });
  });

  it('excludes unexpected configuration fields', () => {
    const config = {
      ...createConfig(),
      userId,
      internalField: 'private',
    };

    const dto = toInterviewConfigDto(config);

    expect(dto).not.toHaveProperty('userId');
    expect(dto).not.toHaveProperty('internalField');
  });

  it('returns an independent configuration object', () => {
    const config = createConfig();
    const dto = toInterviewConfigDto(config);

    dto.technology = 'Angular';

    expect(config.technology).toBe('React');
  });
});

// Evaluation DTO

describe('toInterviewEvaluationDto', () => {
  it('maps all public evaluation fields', () => {
    const evaluation = createEvaluation();

    expect(toInterviewEvaluationDto(evaluation)).toEqual(evaluation);
  });

  it('preserves a zero score', () => {
    const evaluation = {
      ...createEvaluation(),
      score: 0,
      strengths: [],
    };

    const dto = toInterviewEvaluationDto(evaluation);

    expect(dto.score).toBe(0);
    expect(dto.strengths).toEqual([]);
  });

  it('excludes unexpected evaluation fields', () => {
    const evaluation = {
      ...createEvaluation(),
      rawProviderResponse: 'private',
    };

    expect(toInterviewEvaluationDto(evaluation)).not.toHaveProperty('rawProviderResponse');
  });

  it('creates independent evaluation arrays', () => {
    const evaluation = createEvaluation();
    const dto = toInterviewEvaluationDto(evaluation);

    dto.strengths.push('New strength');
    dto.missingKeyPoints.push('New missing point');

    expect(evaluation.strengths).toEqual(['External synchronization']);

    expect(evaluation.missingKeyPoints).toEqual(['Cleanup function']);
  });
});

// Question DTO

describe('toInterviewQuestionDto', () => {
  it('maps only public fields for a pending question', () => {
    const question = createPendingQuestion();

    expect(toInterviewQuestionDto(question)).toEqual({
      id: questionId,
      questionNumber: 1,
      question: question.question,
      topic: question.topic,
      difficulty: 'intermediate',
      maxScore: 10,
      status: 'pending',
      generatedAt: generatedAt.toISOString(),
    });
  });

  it('hides expected answers and key points for pending questions', () => {
    const dto = toInterviewQuestionDto(createPendingQuestion());

    expect(dto).not.toHaveProperty('expectedAnswer');
    expect(dto).not.toHaveProperty('keyPoints');
  });

  it('hides resolution fields for pending questions', () => {
    const dto = toInterviewQuestionDto(createPendingQuestion());

    expect(dto).not.toHaveProperty('candidateAnswer');
    expect(dto).not.toHaveProperty('evaluation');
    expect(dto).not.toHaveProperty('answeredAt');
    expect(dto).not.toHaveProperty('skippedAt');
  });

  it('does not expose internal generation metadata', () => {
    const dto = toInterviewQuestionDto(createPendingQuestion());

    expect(dto).not.toHaveProperty('_id');
    expect(dto).not.toHaveProperty('generationMetadata');
    expect(dto).not.toHaveProperty('evaluationMetadata');
  });

  it('reveals expected answer and evaluation after answering', () => {
    const question = createAnsweredQuestion();
    const dto = toInterviewQuestionDto(question);

    expect(dto).toMatchObject({
      status: 'answered',
      candidateAnswer: question.candidateAnswer,
      expectedAnswer: question.expectedAnswer,
      keyPoints: question.keyPoints,
      evaluation: question.evaluation,
      answeredAt: answeredAt.toISOString(),
    });
  });

  it('hides evaluation metadata for answered questions', () => {
    const dto = toInterviewQuestionDto(createAnsweredQuestion());

    expect(dto).not.toHaveProperty('generationMetadata');
    expect(dto).not.toHaveProperty('evaluationMetadata');
    expect(dto).not.toHaveProperty('skippedAt');
  });

  it('reveals expected answer for skipped questions', () => {
    const question = createSkippedQuestion();
    const dto = toInterviewQuestionDto(question);

    expect(dto).toMatchObject({
      status: 'skipped',
      expectedAnswer: question.expectedAnswer,
      keyPoints: question.keyPoints,
      skippedAt: skippedAt.toISOString(),
    });
  });

  it('does not expose answer evaluation for skipped questions', () => {
    const dto = toInterviewQuestionDto(createSkippedQuestion());

    expect(dto).not.toHaveProperty('candidateAnswer');
    expect(dto).not.toHaveProperty('evaluation');
    expect(dto).not.toHaveProperty('answeredAt');
  });

  it('copies key points independently', () => {
    const question = createAnsweredQuestion();
    const dto = toInterviewQuestionDto(question);

    expect(dto.keyPoints).not.toBe(question.keyPoints);

    dto.keyPoints?.push('Additional key point');

    expect(question.keyPoints).toHaveLength(2);
  });

  it('copies nested evaluation arrays independently', () => {
    const question = createAnsweredQuestion();
    const dto = toInterviewQuestionDto(question);

    dto.evaluation?.strengths.push('Additional strength');

    expect(question.evaluation?.strengths).toHaveLength(1);
  });

  it('omits absent optional answer fields', () => {
    const question: InterviewQuestionDocument = {
      ...createPendingQuestion(),
      status: 'answered',
    };

    const dto = toInterviewQuestionDto(question);

    expect(dto).not.toHaveProperty('candidateAnswer');
    expect(dto).not.toHaveProperty('evaluation');
    expect(dto).not.toHaveProperty('answeredAt');
  });

  it('omits an absent skipped timestamp', () => {
    const question: InterviewQuestionDocument = {
      ...createPendingQuestion(),
      status: 'skipped',
    };

    expect(toInterviewQuestionDto(question)).not.toHaveProperty('skippedAt');
  });
});

// Progress DTO

describe('toInterviewProgressDto', () => {
  it('returns zero progress for a newly started interview', () => {
    expect(toInterviewProgressDto(createSession())).toEqual({
      totalQuestions: 5,
      generatedQuestions: 1,
      answeredQuestions: 0,
      skippedQuestions: 0,
      resolvedQuestions: 0,
      remainingQuestions: 5,
      percentage: 0,
    });
  });

  it('counts answered questions correctly', () => {
    const session = createSession();

    session.questions = [createAnsweredQuestion()];

    expect(toInterviewProgressDto(session)).toEqual({
      totalQuestions: 5,
      generatedQuestions: 1,
      answeredQuestions: 1,
      skippedQuestions: 0,
      resolvedQuestions: 1,
      remainingQuestions: 4,
      percentage: 20,
    });
  });

  it('counts skipped questions as resolved', () => {
    const session = createSession();

    session.questions = [createSkippedQuestion()];

    expect(toInterviewProgressDto(session)).toEqual({
      totalQuestions: 5,
      generatedQuestions: 1,
      answeredQuestions: 0,
      skippedQuestions: 1,
      resolvedQuestions: 1,
      remainingQuestions: 4,
      percentage: 20,
    });
  });

  it('does not count pending questions as resolved', () => {
    const session = createSession();

    session.questions = [
      createAnsweredQuestion(),
      createSkippedQuestion(),
      createPendingQuestion(),
    ];

    expect(toInterviewProgressDto(session)).toEqual({
      totalQuestions: 5,
      generatedQuestions: 3,
      answeredQuestions: 1,
      skippedQuestions: 1,
      resolvedQuestions: 2,
      remainingQuestions: 3,
      percentage: 40,
    });
  });

  it('rounds progress to two decimal places', () => {
    const session = createSession();

    session.config.totalQuestions = 3;
    session.questions = [createAnsweredQuestion()];

    expect(toInterviewProgressDto(session).percentage).toBe(33.33);
  });

  it('returns full progress for completed interviews', () => {
    expect(toInterviewProgressDto(createCompletedSession())).toEqual({
      totalQuestions: 2,
      generatedQuestions: 2,
      answeredQuestions: 1,
      skippedQuestions: 1,
      resolvedQuestions: 2,
      remainingQuestions: 0,
      percentage: 100,
    });
  });
});

// Topic performance DTO

describe('toInterviewTopicPerformanceDto', () => {
  it('maps all topic performance fields', () => {
    const performance = createTopicPerformance();

    expect(toInterviewTopicPerformanceDto(performance)).toEqual(performance);
  });

  it('preserves zero earned score and percentage', () => {
    const performance = {
      ...createTopicPerformance(),
      earnedScore: 0,
      percentage: 0,
    };

    const dto = toInterviewTopicPerformanceDto(performance);

    expect(dto.earnedScore).toBe(0);
    expect(dto.percentage).toBe(0);
  });

  it('excludes unexpected topic fields', () => {
    const performance = {
      ...createTopicPerformance(),
      internalField: 'private',
    };

    expect(toInterviewTopicPerformanceDto(performance)).not.toHaveProperty('internalField');
  });
});

// Report DTO

describe('toInterviewReportDto', () => {
  it('maps all public report fields', () => {
    const report = createReport();

    expect(toInterviewReportDto(report)).toEqual({
      totalQuestions: 2,
      answeredQuestions: 1,
      skippedQuestions: 1,
      earnedScore: 8,
      maximumScore: 20,
      overallScore: 40,
      topicPerformance: [createTopicPerformance()],
      summary: report.summary,
      strengths: report.strengths,
      weaknesses: report.weaknesses,
      recommendations: report.recommendations,
      generatedAt: reportGeneratedAt.toISOString(),
    });
  });

  it('does not expose report generation metadata', () => {
    const dto = toInterviewReportDto(createReport());

    expect(dto).not.toHaveProperty('generationMetadata');
    expect(dto).not.toHaveProperty('provider');
    expect(dto).not.toHaveProperty('model');
    expect(dto).not.toHaveProperty('usage');
  });

  it('preserves a zero overall score', () => {
    const report = {
      ...createReport(),
      overallScore: 0,
      earnedScore: 0,
    };

    const dto = toInterviewReportDto(report);

    expect(dto.overallScore).toBe(0);
    expect(dto.earnedScore).toBe(0);
  });

  it('copies report arrays independently', () => {
    const report = createReport();
    const dto = toInterviewReportDto(report);

    dto.strengths.push('Additional strength');
    dto.weaknesses.push('Additional weakness');
    dto.recommendations.push('Additional recommendation');

    expect(report.strengths).toHaveLength(1);
    expect(report.weaknesses).toHaveLength(1);
    expect(report.recommendations).toHaveLength(1);
  });

  it('copies topic performance objects independently', () => {
    const report = createReport();
    const dto = toInterviewReportDto(report);

    expect(dto.topicPerformance).not.toBe(report.topicPerformance);

    expect(dto.topicPerformance[0]).not.toBe(report.topicPerformance[0]);
  });
});

// Session summary DTO

describe('toInterviewSessionSummaryDto', () => {
  it('maps public session summary fields', () => {
    const session = createSession();

    expect(toInterviewSessionSummaryDto(session)).toEqual({
      id: sessionId,
      config: createConfig(),
      status: 'in_progress',
      progress: {
        totalQuestions: 5,
        generatedQuestions: 1,
        answeredQuestions: 0,
        skippedQuestions: 0,
        resolvedQuestions: 0,
        remainingQuestions: 5,
        percentage: 0,
      },
      reportAvailable: false,
      startedAt: startedAt.toISOString(),
      createdAt: startedAt.toISOString(),
      updatedAt: generatedAt.toISOString(),
    });
  });

  it('does not expose internal session fields', () => {
    const dto = toInterviewSessionSummaryDto(createSession());

    expect(dto).not.toHaveProperty('_id');
    expect(dto).not.toHaveProperty('userId');
    expect(dto).not.toHaveProperty('schemaVersion');
    expect(dto).not.toHaveProperty('__v');
  });

  it('does not expose detailed question or report data', () => {
    const dto = toInterviewSessionSummaryDto(createCompletedSession());

    expect(dto).not.toHaveProperty('questions');
    expect(dto).not.toHaveProperty('currentQuestionIndex');
    expect(dto).not.toHaveProperty('report');
  });

  it('omits completion and score fields for active sessions', () => {
    const dto = toInterviewSessionSummaryDto(createSession());

    expect(dto).not.toHaveProperty('completedAt');
    expect(dto).not.toHaveProperty('overallScore');
    expect(dto.reportAvailable).toBe(false);
  });

  it('includes completion and score fields when available', () => {
    const dto = toInterviewSessionSummaryDto(createCompletedSession());

    expect(dto).toMatchObject({
      status: 'completed',
      completedAt: completedAt.toISOString(),
      overallScore: 40,
      reportAvailable: true,
    });
  });

  it('supports completed sessions without reports', () => {
    const session = createCompletedSession();

    delete session.report;

    const dto = toInterviewSessionSummaryDto(session);

    expect(dto.status).toBe('completed');
    expect(dto.reportAvailable).toBe(false);
    expect(dto).not.toHaveProperty('overallScore');
    expect(dto.completedAt).toBe(completedAt.toISOString());
  });

  it('preserves zero overall score in summaries', () => {
    const session: InterviewSession = {
      ...createCompletedSession(),
      report: {
        ...createReport(),
        overallScore: 0,
      },
    };

    const dto = toInterviewSessionSummaryDto(session);

    expect(dto.overallScore).toBe(0);
    expect(dto.reportAvailable).toBe(true);
  });

  it('preserves abandoned session status', () => {
    const session = createSession();

    session.status = 'abandoned';

    const dto = toInterviewSessionSummaryDto(session);

    expect(dto.status).toBe('abandoned');
    expect(dto).not.toHaveProperty('completedAt');
  });
});

// Detailed session DTO

describe('toInterviewSessionDto', () => {
  it('includes current question index and questions', () => {
    const dto = toInterviewSessionDto(createSession());

    expect(dto.currentQuestionIndex).toBe(0);
    expect(dto.questions).toHaveLength(1);
    expect(dto.questions[0]?.id).toBe(questionId);
  });

  it('does not expose pending question answers', () => {
    const dto = toInterviewSessionDto(createSession());

    expect(dto.questions[0]).not.toHaveProperty('expectedAnswer');

    expect(dto.questions[0]).not.toHaveProperty('keyPoints');
  });

  it('includes report data for completed sessions', () => {
    const dto = toInterviewSessionDto(createCompletedSession());

    expect(dto.reportAvailable).toBe(true);
    expect(dto.report).toEqual(toInterviewReportDto(createReport()));
  });

  it('omits report data when unavailable', () => {
    const dto = toInterviewSessionDto(createSession());

    expect(dto).not.toHaveProperty('report');
    expect(dto.reportAvailable).toBe(false);
  });

  it('does not expose internal fields in serialized JSON', () => {
    const dto = toInterviewSessionDto(createCompletedSession());

    const serialized = JSON.stringify(dto);

    expect(serialized).not.toContain('"userId"');
    expect(serialized).not.toContain('"_id"');
    expect(serialized).not.toContain('"__v"');
    expect(serialized).not.toContain('"schemaVersion"');
    expect(serialized).not.toContain('"generationMetadata"');
    expect(serialized).not.toContain('"evaluationMetadata"');
    expect(serialized).not.toContain('internal-test-model');
    expect(serialized).not.toContain('"promptVersion"');
    expect(serialized).not.toContain('"usage"');
    expect(serialized).not.toContain('"durationMs"');
  });

  it('does not expose pending answers in serialized JSON', () => {
    const session = createSession();
    const question = createPendingQuestion();

    session.questions = [question];

    const serialized = JSON.stringify(toInterviewSessionDto(session));

    expect(serialized).not.toContain(question.expectedAnswer);
    expect(serialized).not.toContain('"keyPoints"');
  });
});

// History DTO

describe('toInterviewHistoryDto', () => {
  it('maps sessions to summaries and preserves pagination', () => {
    const session = InterviewSessionModel.hydrate({
      ...createSession(),
      __v: 0,
    });

    const pagination = {
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    };

    const dto = toInterviewHistoryDto({
      sessions: [session],
      pagination,
    });

    expect(dto.sessions).toEqual([toInterviewSessionSummaryDto(session)]);

    expect(dto.pagination).toEqual(pagination);
  });

  it('supports empty interview history', () => {
    const dto = toInterviewHistoryDto({
      sessions: [],
      pagination: {
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    expect(dto.sessions).toEqual([]);
    expect(dto.pagination.total).toBe(0);
    expect(dto.pagination.totalPages).toBe(0);
  });

  it('excludes detailed questions and reports from history', () => {
    const session = InterviewSessionModel.hydrate({
      ...createCompletedSession(),
      __v: 0,
    });

    const dto = toInterviewHistoryDto({
      sessions: [session],
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    expect(dto.sessions[0]).not.toHaveProperty('questions');
    expect(dto.sessions[0]).not.toHaveProperty('report');
    expect(dto.sessions[0]).not.toHaveProperty('userId');

    expect(dto.sessions[0]?.overallScore).toBe(40);
    expect(dto.sessions[0]?.reportAvailable).toBe(true);
  });

  it('preserves pagination navigation flags', () => {
    const pagination = {
      page: 2,
      limit: 10,
      total: 30,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true,
    };

    const dto = toInterviewHistoryDto({
      sessions: [],
      pagination,
    });

    expect(dto.pagination).toEqual(pagination);
    expect(dto.pagination).not.toBe(pagination);
  });
});

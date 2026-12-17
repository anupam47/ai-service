import type { Request, Response } from 'express';

import { AppError } from '../../shared/errors/app-error.js';

import {
  startInterview,
  getInterview,
  getInterviewHistory,
  getActiveInterviews,
  submitInterviewAnswer,
  skipInterviewQuestion,
  generateNextInterviewQuestion,
  completeInterview,
  abandonInterview,
  getInterviewReport,
  generateInterviewReport,
} from './interview.service.js';

import type {
  StartInterviewRequest,
  InterviewHistoryRequest,
  ActiveInterviewsRequest,
  GetInterviewRequest,
  SubmitInterviewAnswerRequest,
  SkipInterviewQuestionRequest,
  NextInterviewQuestionRequest,
  CompleteInterviewRequest,
  AbandonInterviewRequest,
  GetInterviewReportRequest,
  GenerateInterviewReportRequest,
} from './interview.request.schema.js';

// Internal controller helpers

function requireAuthenticatedUserId(request: Request): string {
  const userId = request.auth?.userId;

  if (!userId) {
    throw new AppError('AUTH_REQUIRED', 401, 'Authentication is required');
  }

  return userId;
}

function getValidatedRequest(response: Response): unknown {
  const validated: unknown = response.locals.validated;

  if (validated === undefined || validated === null) {
    throw new AppError('REQUEST_VALIDATION_MISSING', 500, 'Internal server error');
  }

  return validated;
}

// Start interview

export async function startInterviewController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { body } = getValidatedRequest(response) as StartInterviewRequest;

  const data = await startInterview({
    userId,
    config: body,
  });

  response.status(201).json({
    success: true,
    data,
  });
}

// Retrieve interview history

export async function getInterviewHistoryController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { query } = getValidatedRequest(response) as InterviewHistoryRequest;

  const data = await getInterviewHistory({
    userId,
    page: query.page,
    limit: query.limit,
    ...(query.status !== undefined ? { status: query.status } : {}),
  });

  response.status(200).json({
    success: true,
    data,
  });
}

// Retrieve active interviews

export async function getActiveInterviewsController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { query } = getValidatedRequest(response) as ActiveInterviewsRequest;

  const data = await getActiveInterviews({
    userId,
    limit: query.limit,
  });

  response.status(200).json({
    success: true,
    data,
  });
}

// Retrieve owned interview session

export async function getInterviewController(request: Request, response: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { params } = getValidatedRequest(response) as GetInterviewRequest;

  const data = await getInterview({
    userId,
    sessionId: params.id,
  });

  response.status(200).json({
    success: true,
    data,
  });
}

// Submit candidate answer

export async function submitInterviewAnswerController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { params, body } = getValidatedRequest(response) as SubmitInterviewAnswerRequest;

  const data = await submitInterviewAnswer({
    userId,
    sessionId: params.id,
    questionId: body.questionId,
    candidateAnswer: body.candidateAnswer,
  });

  response.status(200).json({
    success: true,
    data,
  });
}

// Skip current question

export async function skipInterviewQuestionController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { params, body } = getValidatedRequest(response) as SkipInterviewQuestionRequest;

  const data = await skipInterviewQuestion({
    userId,
    sessionId: params.id,
    questionId: body.questionId,
  });

  response.status(200).json({
    success: true,
    data,
  });
}

// Generate next interview question

export async function generateNextInterviewQuestionController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { params, body } = getValidatedRequest(response) as NextInterviewQuestionRequest;

  const data = await generateNextInterviewQuestion({
    userId,
    sessionId: params.id,
    previousQuestionId: body.previousQuestionId,
  });

  response.status(200).json({
    success: true,
    data,
  });
}

// Complete interview session

export async function completeInterviewController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { params } = getValidatedRequest(response) as CompleteInterviewRequest;

  const data = await completeInterview({
    userId,
    sessionId: params.id,
  });

  response.status(200).json({
    success: true,
    data,
  });
}

// Abandon interview session

export async function abandonInterviewController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { params } = getValidatedRequest(response) as AbandonInterviewRequest;

  const data = await abandonInterview({
    userId,
    sessionId: params.id,
  });

  response.status(200).json({
    success: true,
    data,
  });
}

// Retrieve interview performance report

export async function getInterviewReportController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { params } = getValidatedRequest(response) as GetInterviewReportRequest;

  const data = await getInterviewReport({
    userId,
    sessionId: params.id,
  });

  response.status(200).json({
    success: true,
    data,
  });
}

// Generate and persist interview performance report

export async function generateInterviewReportController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(request);

  const { params } = getValidatedRequest(response) as GenerateInterviewReportRequest;

  const data = await generateInterviewReport({
    userId,
    sessionId: params.id,
  });

  response.status(200).json({
    success: true,
    data,
  });
}

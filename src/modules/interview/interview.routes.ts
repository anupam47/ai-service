import { Router } from 'express';

import { authenticate } from '../../shared/middlewares/authenticate.middleware.js';
import { authorizeRoles } from '../../shared/middlewares/authorize-roles.middleware.js';
import {
  generalApiRateLimiter,
  aiGenerationRateLimiter,
} from '../../shared/middlewares/rate-limit.middleware.js';
import { validateRequest } from '../../shared/middlewares/validate-request.middleware.js';

import {
  startInterviewController,
  getInterviewHistoryController,
  getActiveInterviewsController,
  getInterviewController,
  submitInterviewAnswerController,
  skipInterviewQuestionController,
  generateNextInterviewQuestionController,
  completeInterviewController,
  abandonInterviewController,
  getInterviewReportController,
  generateInterviewReportController,
} from './interview.controller.js';

import {
  startInterviewRequestSchema,
  interviewHistoryRequestSchema,
  activeInterviewsRequestSchema,
  getInterviewRequestSchema,
  submitInterviewAnswerRequestSchema,
  skipInterviewQuestionRequestSchema,
  nextInterviewQuestionRequestSchema,
  completeInterviewRequestSchema,
  abandonInterviewRequestSchema,
  getInterviewReportRequestSchema,
  generateInterviewReportRequestSchema,
} from './interview.request.schema.js';

export const interviewRouter = Router();

// Shared authentication and role authorization

interviewRouter.use(authenticate, authorizeRoles('user', 'admin', 'superadmin', 'owner'));

// Start interview

interviewRouter.post(
  '/',
  aiGenerationRateLimiter,
  validateRequest(startInterviewRequestSchema),
  startInterviewController,
);

// Retrieve interview history

interviewRouter.get(
  '/',
  generalApiRateLimiter,
  validateRequest(interviewHistoryRequestSchema),
  getInterviewHistoryController,
);

// Retrieve active interviews

interviewRouter.get(
  '/active',
  generalApiRateLimiter,
  validateRequest(activeInterviewsRequestSchema),
  getActiveInterviewsController,
);

// Retrieve owned interview session

interviewRouter.get(
  '/:id',
  generalApiRateLimiter,
  validateRequest(getInterviewRequestSchema),
  getInterviewController,
);

// Submit and evaluate candidate answer

interviewRouter.post(
  '/:id/answers',
  aiGenerationRateLimiter,
  validateRequest(submitInterviewAnswerRequestSchema),
  submitInterviewAnswerController,
);

// Skip current question

interviewRouter.post(
  '/:id/skip',
  generalApiRateLimiter,
  validateRequest(skipInterviewQuestionRequestSchema),
  skipInterviewQuestionController,
);

// Generate next question

interviewRouter.post(
  '/:id/next-question',
  aiGenerationRateLimiter,
  validateRequest(nextInterviewQuestionRequestSchema),
  generateNextInterviewQuestionController,
);

// Complete interview session

interviewRouter.post(
  '/:id/complete',
  generalApiRateLimiter,
  validateRequest(completeInterviewRequestSchema),
  completeInterviewController,
);

// Abandon interview session

interviewRouter.post(
  '/:id/abandon',
  generalApiRateLimiter,
  validateRequest(abandonInterviewRequestSchema),
  abandonInterviewController,
);

// Retrieve interview performance report

interviewRouter.get(
  '/:id/report',
  generalApiRateLimiter,
  validateRequest(getInterviewReportRequestSchema),
  getInterviewReportController,
);

// Generate and persist interview performance report

interviewRouter.post(
  '/:id/report',
  aiGenerationRateLimiter,
  validateRequest(generateInterviewReportRequestSchema),
  generateInterviewReportController,
);

import { Error as MongooseError, Types } from 'mongoose';

import type { HydratedDocument } from 'mongoose';

import { AppError } from '../../shared/errors/app-error.js';

import { INTERVIEW_DEFAULTS, INTERVIEW_LIMITS } from './interview.constants.js';

import { InterviewSessionModel } from './interview.model.js';
import {
  INTERVIEW_ACTIVE_SORT,
  INTERVIEW_HISTORY_SORT,
  INTERVIEW_SUMMARY_PROJECTION,
} from './interview.queries.js';

import type { InterviewEvaluation } from './interview.schema.js';

import type {
  InterviewAIMetadata,
  InterviewConfig,
  InterviewQuestionDocument,
  InterviewReportDocument,
  InterviewSession,
  InterviewSessionStatus,
  InterviewSessionSummarySource,
} from './interview.types.js';

export type InterviewSessionDocument = HydratedDocument<InterviewSession>;

export type GeneratedInterviewQuestion = Pick<
  InterviewQuestionDocument,
  | 'question'
  | 'topic'
  | 'difficulty'
  | 'expectedAnswer'
  | 'keyPoints'
  | 'maxScore'
  | 'generationMetadata'
  | 'generatedAt'
>;

export interface CreateInterviewSessionInput {
  userId: string;
  config: InterviewConfig;
  firstQuestion: GeneratedInterviewQuestion;
  startedAt: Date;
}

export interface FindInterviewSessionsInput {
  userId: string;
  page?: number;
  limit?: number;
  status?: InterviewSessionStatus;
}

export interface InterviewSessionPage {
  sessions: InterviewSessionSummarySource[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

export interface InterviewSessionOperationInput {
  userId: string;
  sessionId: string;
}

export interface InterviewQuestionOperationInput extends InterviewSessionOperationInput {
  questionId: string;
}

export interface SaveInterviewAnswerInput extends InterviewQuestionOperationInput {
  candidateAnswer: string;
  evaluation: InterviewEvaluation;
  evaluationMetadata: InterviewAIMetadata;
  answeredAt: Date;
}

export interface SkipInterviewQuestionInput extends InterviewQuestionOperationInput {
  skippedAt: Date;
}

export interface AppendInterviewQuestionInput extends InterviewSessionOperationInput {
  previousQuestionId: string;
  question: GeneratedInterviewQuestion;
}

export interface CompleteInterviewSessionInput extends InterviewSessionOperationInput {
  completedAt: Date;
}

export interface SaveInterviewReportInput extends InterviewSessionOperationInput {
  report: InterviewReportDocument;
}

const PAGINATION = Object.freeze({
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 10,
  MAX_LIMIT: 50,
});

function toObjectId(value: string, field: string): Types.ObjectId {
  if (!/^[a-fA-F0-9]{24}$/.test(value)) {
    throw new AppError('INTERVIEW_INVALID_IDENTIFIER', 400, `Invalid ${field}`);
  }

  return new Types.ObjectId(value);
}

function validatePagination(page: number, limit: number): void {
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > PAGINATION.MAX_LIMIT ||
    !Number.isSafeInteger((page - 1) * limit)
  ) {
    throw new AppError('INTERVIEW_INVALID_PAGINATION', 400, 'Invalid pagination parameters');
  }
}

async function requireOwnedSession(
  userId: string,
  sessionId: string,
): Promise<InterviewSessionDocument> {
  const session = await findInterviewSessionById(userId, sessionId);

  if (!session) {
    throw new AppError('INTERVIEW_SESSION_NOT_FOUND', 404, 'Interview session not found');
  }

  return session;
}

function assertSessionInProgress(session: InterviewSessionDocument): void {
  if (session.status !== 'in_progress') {
    throw new AppError('INTERVIEW_SESSION_NOT_ACTIVE', 409, 'Interview session is not active');
  }
}

function requireCurrentQuestion(
  session: InterviewSessionDocument,
  questionId: string,
): InterviewQuestionDocument {
  const objectId = toObjectId(questionId, 'questionId');

  const question = session.questions[session.currentQuestionIndex];

  if (!question?._id.equals(objectId)) {
    throw new AppError(
      'INTERVIEW_QUESTION_NOT_CURRENT',
      409,
      'Question is not the current interview question',
    );
  }

  return question;
}

function assertQuestionPending(question: InterviewQuestionDocument): void {
  if (question.status !== 'pending') {
    throw new AppError(
      'INTERVIEW_QUESTION_ALREADY_RESOLVED',
      409,
      'Interview question has already been resolved',
    );
  }
}

async function saveSession(session: InterviewSessionDocument): Promise<InterviewSessionDocument> {
  try {
    return await session.save();
  } catch (error: unknown) {
    if (
      error instanceof MongooseError.VersionError ||
      error instanceof MongooseError.DocumentNotFoundError
    ) {
      throw new AppError(
        'INTERVIEW_CONCURRENT_MODIFICATION',
        409,
        'Interview session changed. Reload and try again',
      );
    }

    throw error;
  }
}

// Create interview session

export async function createInterviewSession(
  input: CreateInterviewSessionInput,
): Promise<InterviewSessionDocument> {
  const userId = toObjectId(input.userId, 'userId');

  return InterviewSessionModel.create({
    userId,

    config: input.config,

    status: INTERVIEW_DEFAULTS.SESSION_STATUS,

    currentQuestionIndex: INTERVIEW_DEFAULTS.CURRENT_QUESTION_INDEX,

    questions: [
      {
        ...input.firstQuestion,

        questionNumber: 1,

        status: INTERVIEW_DEFAULTS.QUESTION_STATUS,
      },
    ],

    schemaVersion: INTERVIEW_DEFAULTS.SCHEMA_VERSION,

    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Mongoose accepts native JavaScript Date values.
    startedAt: input.startedAt,
  });
}

// Retrieve a session belonging to the user

export async function findInterviewSessionById(
  userId: string,
  sessionId: string,
): Promise<InterviewSessionDocument | null> {
  return InterviewSessionModel.findOne({
    _id: toObjectId(sessionId, 'sessionId'),
    userId: toObjectId(userId, 'userId'),
  }).exec();
}

// Retrieve paginated interview history

export async function findInterviewSessions(
  input: FindInterviewSessionsInput,
): Promise<InterviewSessionPage> {
  const userId = toObjectId(input.userId, 'userId');

  const page = input.page ?? PAGINATION.DEFAULT_PAGE;

  const limit = input.limit ?? PAGINATION.DEFAULT_LIMIT;

  validatePagination(page, limit);

  const filter = {
    userId,

    ...(input.status ? { status: input.status } : {}),
  };

  const skip = (page - 1) * limit;

  const [sessions, total] = await Promise.all([
    InterviewSessionModel.find(filter)
      .select(INTERVIEW_SUMMARY_PROJECTION)
      .sort(INTERVIEW_HISTORY_SORT)
      .skip(skip)
      .limit(limit)
      .lean<InterviewSessionSummarySource[]>()
      .exec(),

    InterviewSessionModel.countDocuments(filter).exec(),
  ]);

  const totalPages = Math.ceil(total / limit);

  return {
    sessions,

    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

// Retrieve resumable interview sessions

export async function findActiveInterviewSessions(
  userId: string,
  limit: number = PAGINATION.DEFAULT_LIMIT,
): Promise<InterviewSessionSummarySource[]> {
  validatePagination(1, limit);

  return InterviewSessionModel.find({
    userId: toObjectId(userId, 'userId'),
    status: 'in_progress',
  })
    .select(INTERVIEW_SUMMARY_PROJECTION)
    .sort(INTERVIEW_ACTIVE_SORT)
    .limit(limit)
    .lean<InterviewSessionSummarySource[]>()
    .exec();
}

// Persist candidate answer and evaluation

export async function saveInterviewAnswer(
  input: SaveInterviewAnswerInput,
): Promise<InterviewSessionDocument> {
  const candidateAnswer = input.candidateAnswer.trim();

  if (
    candidateAnswer.length === 0 ||
    candidateAnswer.length > INTERVIEW_LIMITS.MAX_CANDIDATE_ANSWER_LENGTH
  ) {
    throw new AppError('INTERVIEW_INVALID_CANDIDATE_ANSWER', 400, 'Invalid candidate answer');
  }

  const session = await requireOwnedSession(input.userId, input.sessionId);

  assertSessionInProgress(session);

  const question = requireCurrentQuestion(session, input.questionId);

  assertQuestionPending(question);

  question.candidateAnswer = candidateAnswer;
  question.evaluation = input.evaluation;
  question.evaluationMetadata = input.evaluationMetadata;
  question.answeredAt = input.answeredAt;
  question.status = 'answered';

  return saveSession(session);
}

// Skip current interview question

export async function skipInterviewQuestion(
  input: SkipInterviewQuestionInput,
): Promise<InterviewSessionDocument> {
  const session = await requireOwnedSession(input.userId, input.sessionId);

  assertSessionInProgress(session);

  const question = requireCurrentQuestion(session, input.questionId);

  assertQuestionPending(question);

  question.skippedAt = input.skippedAt;
  question.status = 'skipped';

  return saveSession(session);
}

// Append next generated interview question

export async function appendInterviewQuestion(
  input: AppendInterviewQuestionInput,
): Promise<InterviewSessionDocument> {
  const session = await requireOwnedSession(input.userId, input.sessionId);

  assertSessionInProgress(session);

  const previousQuestion = requireCurrentQuestion(session, input.previousQuestionId);

  if (previousQuestion.status === 'pending') {
    throw new AppError(
      'INTERVIEW_CURRENT_QUESTION_PENDING',
      409,
      'Resolve the current question first',
    );
  }

  if (session.questions.length >= session.config.totalQuestions) {
    throw new AppError('INTERVIEW_QUESTION_LIMIT_REACHED', 409, 'Interview question limit reached');
  }

  const nextQuestion: InterviewQuestionDocument = {
    ...input.question,

    _id: new Types.ObjectId(),

    questionNumber: session.questions.length + 1,

    status: INTERVIEW_DEFAULTS.QUESTION_STATUS,
  };

  session.questions.push(nextQuestion);

  session.currentQuestionIndex = session.questions.length - 1;

  return saveSession(session);
}

// Complete interview session

export async function completeInterviewSession(
  input: CompleteInterviewSessionInput,
): Promise<InterviewSessionDocument> {
  const session = await requireOwnedSession(input.userId, input.sessionId);

  assertSessionInProgress(session);

  if (session.questions.length !== session.config.totalQuestions) {
    throw new AppError(
      'INTERVIEW_QUESTIONS_INCOMPLETE',
      409,
      'Not all interview questions have been generated',
    );
  }

  const hasPendingQuestions = session.questions.some((question) => question.status === 'pending');

  if (hasPendingQuestions) {
    throw new AppError(
      'INTERVIEW_PENDING_QUESTIONS',
      409,
      'Resolve all interview questions before completion',
    );
  }

  session.status = 'completed';
  session.completedAt = input.completedAt;

  return saveSession(session);
}

// Abandon interview session

export async function abandonInterviewSession(
  input: InterviewSessionOperationInput,
): Promise<InterviewSessionDocument> {
  const session = await requireOwnedSession(input.userId, input.sessionId);

  assertSessionInProgress(session);

  session.status = 'abandoned';

  return saveSession(session);
}

// Persist interview performance report

export async function saveInterviewReport(
  input: SaveInterviewReportInput,
): Promise<InterviewSessionDocument> {
  const session = await requireOwnedSession(input.userId, input.sessionId);

  if (session.status !== 'completed') {
    throw new AppError(
      'INTERVIEW_SESSION_NOT_COMPLETED',
      409,
      'Complete the interview before saving a report',
    );
  }

  if (session.report) {
    throw new AppError('INTERVIEW_REPORT_ALREADY_EXISTS', 409, 'Interview report already exists');
  }

  session.report = input.report;

  return saveSession(session);
}

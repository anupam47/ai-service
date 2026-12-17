import { AppError } from '../../shared/errors/app-error.js';

import type { LLMStructuredGenerationResult } from '../../integrations/llm/llm.types.js';

import { INTERVIEW_LIMITS } from './interview.constants.js';

import {
  generateInterviewQuestion,
  evaluateInterviewAnswer,
  generateAdaptiveInterviewQuestion,
  generateInterviewReport as generateReportContent,
} from './interview.generation.js';

import { extractInterviewPerformance } from './interview.performance.js';

import { calculateInterviewReportPerformance } from './interview.scoring.js';

import { selectNextInterviewQuestion } from './interview.adaptive.js';

import { INTERVIEW_PROMPT_VERSION } from './interview.prompts.js';

import {
  createInterviewSession,
  findInterviewSessionById,
  findInterviewSessions,
  findActiveInterviewSessions,
  saveInterviewAnswer,
  skipInterviewQuestion as skipQuestionInRepository,
  appendInterviewQuestion,
  completeInterviewSession,
  abandonInterviewSession,
  saveInterviewReport,
} from './interview.repository.js';

import type {
  FindInterviewSessionsInput,
  InterviewSessionOperationInput,
  InterviewQuestionOperationInput,
  InterviewSessionDocument,
} from './interview.repository.js';

import {
  toInterviewSessionDto,
  toInterviewSessionSummaryDto,
  toInterviewHistoryDto,
  toInterviewReportDto,
} from './interview.mapper.js';

import type {
  InterviewSessionDto,
  InterviewSessionSummaryDto,
  InterviewHistoryDto,
  InterviewReportDto,
} from './interview.dto.js';

import type {
  InterviewAIMetadata,
  InterviewConfig,
  InterviewQuestionDocument,
} from './interview.types.js';

// Service input contracts

export interface StartInterviewInput {
  userId: string;
  config: InterviewConfig;
}

export interface GetActiveInterviewsInput {
  userId: string;
  limit?: number;
}

export interface SubmitInterviewAnswerInput extends InterviewQuestionOperationInput {
  candidateAnswer: string;
}

export interface GenerateNextInterviewQuestionInput extends InterviewSessionOperationInput {
  previousQuestionId: string;
}

// Internal helpers

function createGenerationMetadata<T>(
  result: LLMStructuredGenerationResult<T>,
  startedAt: number,
  generatedAt: Date,
): InterviewAIMetadata {
  return {
    provider: result.provider,
    model: result.model,
    promptVersion: INTERVIEW_PROMPT_VERSION,
    usage: {
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      totalTokens: result.usage.totalTokens,
    },
    durationMs: Math.max(0, generatedAt.getTime() - startedAt),
    generatedAt,
  };
}

function createPromptContext(config: InterviewConfig) {
  return {
    technology: config.technology,
    experienceYears: config.experienceYears,
    difficulty: config.difficulty,
    interviewType: config.interviewType,
  };
}

async function requireOwnedSession(
  input: InterviewSessionOperationInput,
): Promise<InterviewSessionDocument> {
  const session = await findInterviewSessionById(input.userId, input.sessionId);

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
  if (!/^[a-fA-F0-9]{24}$/.test(questionId)) {
    throw new AppError('INTERVIEW_INVALID_IDENTIFIER', 400, 'Invalid questionId');
  }

  const question = session.questions[session.currentQuestionIndex];

  if (question?._id.toHexString() !== questionId.toLowerCase()) {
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

function validateCandidateAnswer(answer: string): string {
  const candidateAnswer = answer.trim();

  if (
    candidateAnswer.length === 0 ||
    answer.length > INTERVIEW_LIMITS.MAX_CANDIDATE_ANSWER_LENGTH
  ) {
    throw new AppError('INTERVIEW_INVALID_CANDIDATE_ANSWER', 400, 'Invalid candidate answer');
  }

  return candidateAnswer;
}

// Start interview

export async function startInterview(input: StartInterviewInput): Promise<InterviewSessionDto> {
  const startedAt = new Date();

  const generationStartedAt = Date.now();

  const result = await generateInterviewQuestion(createPromptContext(input.config));

  const generatedAt = new Date();

  const generationMetadata = createGenerationMetadata(result, generationStartedAt, generatedAt);

  const session = await createInterviewSession({
    userId: input.userId,
    config: input.config,
    firstQuestion: {
      ...result.data,
      generationMetadata,
      generatedAt,
    },
    startedAt,
  });

  return toInterviewSessionDto(session);
}

// Retrieve owned interview session

export async function getInterview(
  input: InterviewSessionOperationInput,
): Promise<InterviewSessionDto> {
  const session = await requireOwnedSession(input);

  return toInterviewSessionDto(session);
}

// Retrieve interview history

export async function getInterviewHistory(
  input: FindInterviewSessionsInput,
): Promise<InterviewHistoryDto> {
  const result = await findInterviewSessions(input);

  return toInterviewHistoryDto(result);
}

// Retrieve active interviews

export async function getActiveInterviews(
  input: GetActiveInterviewsInput,
): Promise<InterviewSessionSummaryDto[]> {
  const sessions = await findActiveInterviewSessions(input.userId, input.limit);

  return sessions.map(toInterviewSessionSummaryDto);
}

// Submit and evaluate candidate answer

export async function submitInterviewAnswer(
  input: SubmitInterviewAnswerInput,
): Promise<InterviewSessionDto> {
  const candidateAnswer = validateCandidateAnswer(input.candidateAnswer);

  const session = await requireOwnedSession(input);

  assertSessionInProgress(session);

  const question = requireCurrentQuestion(session, input.questionId);

  assertQuestionPending(question);

  const generationStartedAt = Date.now();

  const result = await evaluateInterviewAnswer({
    ...createPromptContext(session.config),
    question: question.question,
    expectedAnswer: question.expectedAnswer,
    keyPoints: [...question.keyPoints],
    candidateAnswer,
  });

  const answeredAt = new Date();

  const evaluationMetadata = createGenerationMetadata(result, generationStartedAt, answeredAt);

  const updatedSession = await saveInterviewAnswer({
    userId: input.userId,
    sessionId: input.sessionId,
    questionId: input.questionId,
    candidateAnswer,
    evaluation: result.data,
    evaluationMetadata,
    answeredAt,
  });

  return toInterviewSessionDto(updatedSession);
}

// Skip current question without AI generation

export async function skipInterviewQuestion(
  input: InterviewQuestionOperationInput,
): Promise<InterviewSessionDto> {
  const session = await skipQuestionInRepository({
    userId: input.userId,
    sessionId: input.sessionId,
    questionId: input.questionId,
    skippedAt: new Date(),
  });

  return toInterviewSessionDto(session);
}

// Generate and persist next question

export async function generateNextInterviewQuestion(
  input: GenerateNextInterviewQuestionInput,
): Promise<InterviewSessionDto> {
  const session = await requireOwnedSession(input);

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

  const performance = extractInterviewPerformance(session.questions);

  const selection = selectNextInterviewQuestion(createPromptContext(session.config), performance);

  const generationStartedAt = Date.now();

  const result =
    selection.mode === 'adaptive'
      ? await generateAdaptiveInterviewQuestion(selection.promptInput)
      : await generateInterviewQuestion(selection.promptInput);

  const generatedAt = new Date();

  const generationMetadata = createGenerationMetadata(result, generationStartedAt, generatedAt);

  const updatedSession = await appendInterviewQuestion({
    userId: input.userId,
    sessionId: input.sessionId,
    previousQuestionId: input.previousQuestionId,
    question: {
      ...result.data,
      generationMetadata,
      generatedAt,
    },
  });

  return toInterviewSessionDto(updatedSession);
}

// Complete interview session

export async function completeInterview(
  input: InterviewSessionOperationInput,
): Promise<InterviewSessionDto> {
  const session = await completeInterviewSession({
    userId: input.userId,
    sessionId: input.sessionId,
    completedAt: new Date(),
  });

  return toInterviewSessionDto(session);
}

// Abandon interview session

export async function abandonInterview(
  input: InterviewSessionOperationInput,
): Promise<InterviewSessionDto> {
  const session = await abandonInterviewSession({
    userId: input.userId,
    sessionId: input.sessionId,
  });

  return toInterviewSessionDto(session);
}

// Retrieve existing interview performance report

export async function getInterviewReport(
  input: InterviewSessionOperationInput,
): Promise<InterviewReportDto> {
  const session = await requireOwnedSession(input);

  if (session.status !== 'completed') {
    throw new AppError(
      'INTERVIEW_SESSION_NOT_COMPLETED',
      409,
      'Complete the interview before retrieving the report',
    );
  }

  if (!session.report) {
    throw new AppError('INTERVIEW_REPORT_NOT_AVAILABLE', 404, 'Interview report is not available');
  }

  return toInterviewReportDto(session.report);
}

// Generate and persist interview performance report

export async function generateInterviewReport(
  input: InterviewSessionOperationInput,
): Promise<InterviewReportDto> {
  const session = await requireOwnedSession(input);

  if (session.status !== 'completed') {
    throw new AppError(
      'INTERVIEW_SESSION_NOT_COMPLETED',
      409,
      'Complete the interview before generating the report',
    );
  }

  if (session.report) {
    return toInterviewReportDto(session.report);
  }

  const performance = calculateInterviewReportPerformance(session.questions);

  const evaluations = session.questions.flatMap((question) =>
    question.status === 'answered' && question.evaluation
      ? [
          {
            topic: question.topic,
            score: question.evaluation.score,
            feedback: question.evaluation.feedback,
          },
        ]
      : [],
  );

  if (
    performance.totalQuestions !== session.config.totalQuestions ||
    performance.answeredQuestions + performance.skippedQuestions !== performance.totalQuestions ||
    evaluations.length !== performance.answeredQuestions
  ) {
    throw new AppError(
      'INTERVIEW_REPORT_INVALID_SESSION',
      409,
      'Interview session does not contain complete evaluation data',
    );
  }

  const generationStartedAt = Date.now();

  const result = await generateReportContent({
    ...createPromptContext(session.config),
    totalQuestions: performance.totalQuestions,
    answeredQuestions: performance.answeredQuestions,
    skippedQuestions: performance.skippedQuestions,
    overallScore: performance.overallScore,
    evaluations,
  });

  const generatedAt = new Date();

  const generationMetadata = createGenerationMetadata(result, generationStartedAt, generatedAt);

  try {
    const updatedSession = await saveInterviewReport({
      userId: input.userId,
      sessionId: input.sessionId,
      report: {
        ...performance,
        summary: result.data.summary,
        strengths: [...result.data.strengths],
        weaknesses: [...result.data.weaknesses],
        recommendations: [...result.data.recommendations],
        generationMetadata,
        generatedAt,
      },
    });

    if (!updatedSession.report) {
      throw new AppError(
        'INTERVIEW_REPORT_PERSISTENCE_FAILED',
        500,
        'Unable to save interview report',
      );
    }

    return toInterviewReportDto(updatedSession.report);
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === 'INTERVIEW_REPORT_ALREADY_EXISTS' ||
        error.code === 'INTERVIEW_CONCURRENT_MODIFICATION')
    ) {
      // A concurrent request may have persisted the report first.
      const latestSession = await requireOwnedSession(input);

      if (latestSession.status === 'completed' && latestSession.report) {
        return toInterviewReportDto(latestSession.report);
      }
    }

    throw error;
  }
}

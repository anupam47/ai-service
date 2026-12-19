import { generateLLMStructured } from '../../integrations/llm/llm.service.js';
import { withLLMOperation } from '../../integrations/llm/llm.observability.js';

import type { LLMStructuredGenerationResult } from '../../integrations/llm/llm.types.js';

import { AppError } from '../../shared/errors/app-error.js';

import {
  buildQuestionPrompt,
  buildAnswerEvaluationPrompt,
  buildAdaptiveQuestionPrompt,
  buildInterviewReportPrompt,
} from './interview.prompts.js';

import {
  interviewQuestionSchema,
  interviewEvaluationSchema,
  interviewAdaptiveQuestionSchema,
  interviewReportSchema,
} from './interview.schema.js';

import type {
  InterviewQuestion,
  InterviewEvaluation,
  InterviewAdaptiveQuestion,
  InterviewReport,
} from './interview.schema.js';

import {
  questionPromptInputSchema,
  answerEvaluationPromptInputSchema,
  adaptiveQuestionPromptInputSchema,
  interviewReportPromptInputSchema,
  validateInterviewPromptInput,
  assertQuestionSafeguards,
} from './interview.safeguards.js';

export async function generateInterviewQuestion(
  input: unknown,
): Promise<LLMStructuredGenerationResult<InterviewQuestion>> {
  const context = validateInterviewPromptInput(questionPromptInputSchema, input);

  const prompt = buildQuestionPrompt(context);

  const result = await withLLMOperation('question_generation', () =>
    generateLLMStructured({
      ...prompt,
      schema: interviewQuestionSchema,
    }),
  );

  assertQuestionSafeguards(result.data, context);

  return result;
}

export async function evaluateInterviewAnswer(
  input: unknown,
): Promise<LLMStructuredGenerationResult<InterviewEvaluation>> {
  const context = validateInterviewPromptInput(answerEvaluationPromptInputSchema, input);

  if (!context.candidateAnswer) {
    throw new AppError('INTERVIEW_INVALID_CANDIDATE_ANSWER', 400, 'Invalid candidate answer');
  }

  const prompt = buildAnswerEvaluationPrompt(context);

  const result = await withLLMOperation('answer_evaluation', () =>
    generateLLMStructured({
      ...prompt,
      schema: interviewEvaluationSchema,
    }),
  );

  if (result.data.score === 0) {
    return {
      ...result,
      data: {
        ...result.data,
        strengths: [],
      },
    };
  }

  return result;
}

export async function generateAdaptiveInterviewQuestion(
  input: unknown,
): Promise<LLMStructuredGenerationResult<InterviewAdaptiveQuestion>> {
  const context = validateInterviewPromptInput(adaptiveQuestionPromptInputSchema, input);

  const prompt = buildAdaptiveQuestionPrompt(context);

  const result = await withLLMOperation('adaptive_question_generation', () =>
    generateLLMStructured({
      ...prompt,
      schema: interviewAdaptiveQuestionSchema,
    }),
  );

  assertQuestionSafeguards(result.data, {
    ...context,
    previousQuestions: [...(context.previousQuestions ?? []), context.previousQuestion],
  });

  return result;
}

export async function generateInterviewReport(
  input: unknown,
): Promise<LLMStructuredGenerationResult<InterviewReport>> {
  const context = validateInterviewPromptInput(interviewReportPromptInputSchema, input);

  const prompt = buildInterviewReportPrompt(context);

  return withLLMOperation('report_generation', () =>
    generateLLMStructured({
      ...prompt,
      schema: interviewReportSchema,
    }),
  );
}

import { generateLLMStructured } from '../../integrations/llm/llm.service.js';

import type { LLMStructuredGenerationResult } from '../../integrations/llm/llm.types.js';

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

  const result = await generateLLMStructured({
    ...prompt,
    schema: interviewQuestionSchema,
  });

  assertQuestionSafeguards(result.data, context);

  return result;
}

export async function evaluateInterviewAnswer(
  input: unknown,
): Promise<LLMStructuredGenerationResult<InterviewEvaluation>> {
  const context = validateInterviewPromptInput(answerEvaluationPromptInputSchema, input);

  const prompt = buildAnswerEvaluationPrompt(context);

  const result = await generateLLMStructured({
    ...prompt,
    schema: interviewEvaluationSchema,
  });

  if (!context.candidateAnswer) {
    return {
      ...result,
      data: {
        ...result.data,
        score: 0,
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

  const result = await generateLLMStructured({
    ...prompt,
    schema: interviewAdaptiveQuestionSchema,
  });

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

  return generateLLMStructured({
    ...prompt,
    schema: interviewReportSchema,
  });
}

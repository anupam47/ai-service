import type { InterviewPerformanceContext } from './interview.performance.js';

import type {
  InterviewPromptContext,
  QuestionPromptInput,
  AdaptiveQuestionPromptInput,
} from './interview.prompts.js';

export const ADAPTIVE_SCORE_THRESHOLDS = {
  FOUNDATIONAL_MAX_SCORE: 3,
  COMPARABLE_MAX_SCORE: 7,
} as const;

export type AdaptiveQuestionStrategy =
  'reinforce_foundations' | 'maintain_challenge' | 'increase_depth';

export interface CoverageBasedQuestionSelection {
  strategy: 'coverage_based';
  mode: 'standard';
  promptInput: QuestionPromptInput;
}

export interface AdaptiveQuestionSelection {
  strategy: AdaptiveQuestionStrategy;
  mode: 'adaptive';
  promptInput: AdaptiveQuestionPromptInput;
}

export type NextQuestionSelection = CoverageBasedQuestionSelection | AdaptiveQuestionSelection;

export function determineAdaptiveStrategy(score: number): AdaptiveQuestionStrategy {
  if (score <= ADAPTIVE_SCORE_THRESHOLDS.FOUNDATIONAL_MAX_SCORE) {
    return 'reinforce_foundations';
  }

  if (score <= ADAPTIVE_SCORE_THRESHOLDS.COMPARABLE_MAX_SCORE) {
    return 'maintain_challenge';
  }

  return 'increase_depth';
}

export function selectNextInterviewQuestion(
  context: InterviewPromptContext,
  performance: InterviewPerformanceContext,
): NextQuestionSelection {
  const basePromptInput: QuestionPromptInput = {
    technology: context.technology,
    experienceYears: context.experienceYears,
    difficulty: context.difficulty,
    interviewType: context.interviewType,
    previousQuestions: [...performance.previousQuestions],
  };

  const latestEvaluation = performance.latestEvaluatedQuestion;

  if (!latestEvaluation) {
    return {
      strategy: 'coverage_based',
      mode: 'standard',
      promptInput: basePromptInput,
    };
  }

  const strategy = determineAdaptiveStrategy(latestEvaluation.score);

  const weakestTopic = performance.weakTopics[0];

  const focusTopic =
    weakestTopic ?? (strategy === 'reinforce_foundations' ? latestEvaluation.topic : undefined);

  const promptInput: AdaptiveQuestionPromptInput = {
    ...basePromptInput,
    previousQuestion: latestEvaluation.question,
    previousScore: latestEvaluation.score,
    weakTopics: [...performance.weakTopics],
    ...(focusTopic !== undefined ? { focusTopic } : {}),
  };

  return {
    strategy,
    mode: 'adaptive',
    promptInput,
  };
}

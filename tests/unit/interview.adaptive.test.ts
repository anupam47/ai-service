import { describe, expect, it } from 'vitest';

import {
  ADAPTIVE_SCORE_THRESHOLDS,
  determineAdaptiveStrategy,
  selectNextInterviewQuestion,
} from '../../src/modules/interview/interview.adaptive.js';

import type { InterviewPerformanceContext } from '../../src/modules/interview/interview.performance.js';

import type { InterviewPromptContext } from '../../src/modules/interview/interview.prompts.js';

const context: InterviewPromptContext = {
  technology: 'React',
  experienceYears: 3,
  difficulty: 'intermediate',
  interviewType: 'technical',
};

function createPerformance(
  overrides: Partial<InterviewPerformanceContext> = {},
): InterviewPerformanceContext {
  return {
    previousQuestions: [],
    answeredQuestions: 0,
    skippedQuestions: 0,
    latestEvaluatedQuestion: null,
    topicAssessments: [],
    weakTopics: [],
    ...overrides,
  };
}

function createEvaluatedPerformance(
  score: number,
  weakTopics: string[] = [],
): InterviewPerformanceContext {
  return createPerformance({
    previousQuestions: ['Explain React hooks.'],
    answeredQuestions: 1,
    latestEvaluatedQuestion: {
      question: 'Explain React hooks.',
      topic: 'React Hooks',
      score,
    },
    weakTopics,
  });
}

describe('determineAdaptiveStrategy', () => {
  it('uses the configured adaptive score thresholds', () => {
    expect(ADAPTIVE_SCORE_THRESHOLDS).toEqual({
      FOUNDATIONAL_MAX_SCORE: 3,
      COMPARABLE_MAX_SCORE: 7,
    });
  });

  it.each([0, 1, 2, 3])('reinforces foundations for score %i', (score) => {
    expect(determineAdaptiveStrategy(score)).toBe('reinforce_foundations');
  });

  it.each([4, 5, 6, 7])('maintains challenge for score %i', (score) => {
    expect(determineAdaptiveStrategy(score)).toBe('maintain_challenge');
  });

  it.each([8, 9, 10])('increases depth for score %i', (score) => {
    expect(determineAdaptiveStrategy(score)).toBe('increase_depth');
  });
});

describe('selectNextInterviewQuestion', () => {
  it('selects coverage-based generation for empty history', () => {
    const result = selectNextInterviewQuestion(context, createPerformance());

    expect(result).toEqual({
      strategy: 'coverage_based',
      mode: 'standard',
      promptInput: {
        ...context,
        previousQuestions: [],
      },
    });
  });

  it('selects standard generation for skipped-only history', () => {
    const result = selectNextInterviewQuestion(
      context,
      createPerformance({
        previousQuestions: ['Explain React hooks.', 'Explain Redux middleware.'],
        skippedQuestions: 2,
      }),
    );

    expect(result).toEqual({
      strategy: 'coverage_based',
      mode: 'standard',
      promptInput: {
        ...context,
        previousQuestions: ['Explain React hooks.', 'Explain Redux middleware.'],
      },
    });
  });

  it.each([
    {
      score: 2,
      strategy: 'reinforce_foundations',
    },
    {
      score: 5,
      strategy: 'maintain_challenge',
    },
    {
      score: 9,
      strategy: 'increase_depth',
    },
  ])('selects $strategy for score $score', ({ score, strategy }) => {
    const result = selectNextInterviewQuestion(context, createEvaluatedPerformance(score));

    expect(result.mode).toBe('adaptive');
    expect(result.strategy).toBe(strategy);
  });

  it('includes the latest evaluated question and score', () => {
    const result = selectNextInterviewQuestion(context, createEvaluatedPerformance(5));

    expect(result).toEqual({
      strategy: 'maintain_challenge',
      mode: 'adaptive',
      promptInput: {
        ...context,
        previousQuestions: ['Explain React hooks.'],
        previousQuestion: 'Explain React hooks.',
        previousScore: 5,
        weakTopics: [],
      },
    });
  });

  it('prioritizes the weakest available topic', () => {
    const result = selectNextInterviewQuestion(
      context,
      createEvaluatedPerformance(4, ['Redux', 'React Hooks', 'Performance']),
    );

    expect(result.promptInput.focusTopic).toBe('Redux');
  });

  it('preserves the complete weak topic list', () => {
    const weakTopics = ['Redux', 'React Hooks'];

    const result = selectNextInterviewQuestion(context, createEvaluatedPerformance(5, weakTopics));

    expect(result.promptInput).toMatchObject({
      weakTopics,
      focusTopic: 'Redux',
    });
  });

  it('focuses on the latest evaluated topic for low scores without weak topics', () => {
    const result = selectNextInterviewQuestion(context, createEvaluatedPerformance(2));

    expect(result.strategy).toBe('reinforce_foundations');
    expect(result.promptInput.focusTopic).toBe('React Hooks');
  });

  it('prioritizes the weakest topic over the latest evaluated topic', () => {
    const result = selectNextInterviewQuestion(context, createEvaluatedPerformance(2, ['Redux']));

    expect(result.promptInput.focusTopic).toBe('Redux');
  });

  it.each([4, 7, 8, 10])(
    'omits the focus topic for score %i when no weak topics exist',
    (score) => {
      const result = selectNextInterviewQuestion(context, createEvaluatedPerformance(score));

      expect(result.promptInput).not.toHaveProperty('focusTopic');
    },
  );

  it('retains weak topic prioritization after a high score', () => {
    const result = selectNextInterviewQuestion(context, createEvaluatedPerformance(9, ['Redux']));

    expect(result.strategy).toBe('increase_depth');
    expect(result.promptInput.focusTopic).toBe('Redux');
  });

  it('uses the latest evaluated answer after a skipped question', () => {
    const performance = createEvaluatedPerformance(8);

    performance.previousQuestions.push('Explain Redux middleware.');

    performance.skippedQuestions = 1;

    const result = selectNextInterviewQuestion(context, performance);

    expect(result).toEqual({
      strategy: 'increase_depth',
      mode: 'adaptive',
      promptInput: {
        ...context,
        previousQuestions: ['Explain React hooks.', 'Explain Redux middleware.'],
        previousQuestion: 'Explain React hooks.',
        previousScore: 8,
        weakTopics: [],
      },
    });
  });

  it('does not interpret skipped questions as zero-score evaluations', () => {
    const result = selectNextInterviewQuestion(
      context,
      createPerformance({
        previousQuestions: ['Explain React hooks.'],
        skippedQuestions: 1,
      }),
    );

    expect(result.strategy).toBe('coverage_based');
    expect(result.promptInput).not.toHaveProperty('previousScore');
  });

  it('distinguishes an evaluated zero score from no evaluation', () => {
    const result = selectNextInterviewQuestion(
      context,
      createEvaluatedPerformance(0, ['React Hooks']),
    );

    expect(result.strategy).toBe('reinforce_foundations');
    expect(result.mode).toBe('adaptive');

    expect(result.promptInput).toMatchObject({
      previousScore: 0,
      focusTopic: 'React Hooks',
    });
  });

  it.each(['beginner', 'intermediate', 'advanced'] as const)(
    'preserves configured %s difficulty for low scores',
    (difficulty) => {
      const result = selectNextInterviewQuestion(
        { ...context, difficulty },
        createEvaluatedPerformance(1),
      );

      expect(result.promptInput.difficulty).toBe(difficulty);
    },
  );

  it.each(['beginner', 'intermediate', 'advanced'] as const)(
    'preserves configured %s difficulty for high scores',
    (difficulty) => {
      const result = selectNextInterviewQuestion(
        { ...context, difficulty },
        createEvaluatedPerformance(10),
      );

      expect(result.promptInput.difficulty).toBe(difficulty);
    },
  );

  it.each(['technical', 'conceptual', 'scenario-based', 'mixed'] as const)(
    'preserves configured %s interview type',
    (interviewType) => {
      const result = selectNextInterviewQuestion(
        { ...context, interviewType },
        createEvaluatedPerformance(5),
      );

      expect(result.promptInput.interviewType).toBe(interviewType);
    },
  );

  it('preserves technology and experience configuration', () => {
    const result = selectNextInterviewQuestion(
      {
        ...context,
        technology: 'Node.js',
        experienceYears: 7,
      },
      createEvaluatedPerformance(8),
    );

    expect(result.promptInput.technology).toBe('Node.js');
    expect(result.promptInput.experienceYears).toBe(7);
  });

  it('preserves all previous questions in their original order', () => {
    const previousQuestions = Array.from(
      { length: 9 },
      (_, index) => `Explain concept ${String(index + 1)}.`,
    );

    const result = selectNextInterviewQuestion(
      context,
      createPerformance({
        previousQuestions,
        skippedQuestions: 9,
      }),
    );

    expect(result.promptInput.previousQuestions).toEqual(previousQuestions);
  });

  it('does not expose unrelated performance fields in the prompt', () => {
    const result = selectNextInterviewQuestion(
      context,
      createEvaluatedPerformance(5, ['React Hooks']),
    );

    expect(result.promptInput).not.toHaveProperty('answeredQuestions');
    expect(result.promptInput).not.toHaveProperty('skippedQuestions');
    expect(result.promptInput).not.toHaveProperty('topicAssessments');
    expect(result.promptInput).not.toHaveProperty('latestEvaluatedQuestion');
  });

  it('does not mutate interview configuration or performance context', () => {
    const performance = createEvaluatedPerformance(3, ['React Hooks', 'Redux']);

    const originalContext = structuredClone(context);
    const originalPerformance = structuredClone(performance);

    selectNextInterviewQuestion(context, performance);

    expect(context).toEqual(originalContext);
    expect(performance).toEqual(originalPerformance);
  });

  it('creates an independent previous question array', () => {
    const performance = createEvaluatedPerformance(5);

    const result = selectNextInterviewQuestion(context, performance);

    expect(result.promptInput.previousQuestions).toEqual(performance.previousQuestions);

    expect(result.promptInput.previousQuestions).not.toBe(performance.previousQuestions);
  });

  it('creates an independent weak topic array', () => {
    const performance = createEvaluatedPerformance(3, ['React Hooks']);

    const result = selectNextInterviewQuestion(context, performance);

    expect(result.mode).toBe('adaptive');

    if (result.mode === 'adaptive') {
      expect(result.promptInput.weakTopics).toEqual(performance.weakTopics);

      expect(result.promptInput.weakTopics).not.toBe(performance.weakTopics);
    }
  });

  it('returns deterministic results for identical inputs', () => {
    const performance = createEvaluatedPerformance(7, ['React Hooks']);

    const first = selectNextInterviewQuestion(context, performance);

    const second = selectNextInterviewQuestion(context, performance);

    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(first.promptInput).not.toBe(second.promptInput);
  });
});

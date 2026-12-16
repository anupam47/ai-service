import { describe, expect, it } from 'vitest';

import {
  interviewDifficultySchema,
  interviewTypeSchema,
  interviewScoreSchema,
  interviewQuestionSchema,
  interviewEvaluationSchema,
  interviewAdaptiveQuestionSchema,
  interviewReportSchema,
} from '../../src/modules/interview/interview.schema.js';

const validQuestion = {
  question: 'Explain the purpose of React useEffect.',
  topic: 'React hooks',
  difficulty: 'intermediate',
  expectedAnswer: 'useEffect synchronizes components with external systems.',
  keyPoints: ['External synchronization', 'Dependency array'],
  maxScore: 10,
};

const validEvaluation = {
  score: 8,
  feedback: 'Good understanding of React hooks.',
  strengths: ['Understands external synchronization'],
  missingKeyPoints: ['Cleanup function'],
  improvedAnswer: 'useEffect synchronizes external systems and supports cleanup.',
};

const validReport = {
  summary: 'Good understanding of React fundamentals.',
  strengths: ['React hooks'],
  weaknesses: ['Performance optimization'],
  recommendations: ['Practice memoization and profiling.'],
};

describe('interviewDifficultySchema', () => {
  it.each(['beginner', 'intermediate', 'advanced'])('accepts difficulty %s', (difficulty) => {
    expect(interviewDifficultySchema.safeParse(difficulty).success).toBe(true);
  });

  it('rejects unsupported difficulty', () => {
    expect(interviewDifficultySchema.safeParse('expert').success).toBe(false);
  });
});

describe('interviewTypeSchema', () => {
  it.each(['technical', 'conceptual', 'scenario-based', 'mixed'])(
    'accepts interview type %s',
    (type) => {
      expect(interviewTypeSchema.safeParse(type).success).toBe(true);
    },
  );

  it('rejects unsupported interview type', () => {
    expect(interviewTypeSchema.safeParse('unknown').success).toBe(false);
  });
});

describe('interviewScoreSchema', () => {
  it.each([0, 5, 10])('accepts valid score %i', (score) => {
    expect(interviewScoreSchema.safeParse(score).success).toBe(true);
  });

  it.each([-1, 11, 5.5, '8', null])('rejects invalid score %j', (score) => {
    expect(interviewScoreSchema.safeParse(score).success).toBe(false);
  });
});

describe('interviewQuestionSchema', () => {
  it('accepts a valid interview question', () => {
    expect(interviewQuestionSchema.parse(validQuestion)).toEqual(validQuestion);
  });

  it('normalizes whitespace in question fields', () => {
    const result = interviewQuestionSchema.parse({
      ...validQuestion,
      question: `  ${validQuestion.question}  `,
      topic: '  React hooks  ',
    });

    expect(result.question).toBe(validQuestion.question);

    expect(result.topic).toBe('React hooks');
  });

  it.each([
    { question: 'Short' },
    { question: 'a'.repeat(2001) },
    { topic: '   ' },
    { topic: 'a'.repeat(101) },
    { difficulty: 'expert' },
    { expectedAnswer: 'Short' },
    { expectedAnswer: 'a'.repeat(5001) },
    { keyPoints: ['Only one key point'] },
    { keyPoints: Array<string>(6).fill('Key point') },
    { keyPoints: ['Valid point', '   '] },
    { maxScore: 5 },
    { maxScore: '10' },
    { unexpectedField: true },
  ])('rejects invalid question fields: %j', (override) => {
    expect(
      interviewQuestionSchema.safeParse({
        ...validQuestion,
        ...override,
      }).success,
    ).toBe(false);
  });

  it('rejects missing required fields', () => {
    expect(
      interviewQuestionSchema.safeParse({
        question: validQuestion.question,
      }).success,
    ).toBe(false);
  });
});

describe('interviewEvaluationSchema', () => {
  it('accepts a valid answer evaluation', () => {
    expect(interviewEvaluationSchema.parse(validEvaluation)).toEqual(validEvaluation);
  });

  it('accepts zero score and empty strengths', () => {
    expect(
      interviewEvaluationSchema.safeParse({
        ...validEvaluation,
        score: 0,
        strengths: [],
      }).success,
    ).toBe(true);
  });

  it('accepts full score and no missing key points', () => {
    expect(
      interviewEvaluationSchema.safeParse({
        ...validEvaluation,
        score: 10,
        missingKeyPoints: [],
      }).success,
    ).toBe(true);
  });

  it.each([
    { score: -1 },
    { score: 11 },
    { score: 7.5 },
    { score: '8' },
    { feedback: '   ' },
    { feedback: 'a'.repeat(3001) },
    { strengths: Array<string>(6).fill('Strength') },
    {
      missingKeyPoints: Array<string>(6).fill('Missing point'),
    },
    { improvedAnswer: '' },
    { improvedAnswer: 'a'.repeat(5001) },
    { unexpectedField: true },
  ])('rejects invalid evaluation fields: %j', (override) => {
    expect(
      interviewEvaluationSchema.safeParse({
        ...validEvaluation,
        ...override,
      }).success,
    ).toBe(false);
  });
});

describe('interviewAdaptiveQuestionSchema', () => {
  it('reuses the initial question schema', () => {
    expect(interviewAdaptiveQuestionSchema).toBe(interviewQuestionSchema);
  });

  it('accepts a valid adaptive question', () => {
    expect(interviewAdaptiveQuestionSchema.safeParse(validQuestion).success).toBe(true);
  });
});

describe('interviewReportSchema', () => {
  it('accepts a valid interview report', () => {
    expect(interviewReportSchema.parse(validReport)).toEqual(validReport);
  });

  it('accepts empty strengths and weaknesses', () => {
    expect(
      interviewReportSchema.safeParse({
        ...validReport,
        strengths: [],
        weaknesses: [],
      }).success,
    ).toBe(true);
  });

  it.each([
    { summary: '' },
    { summary: 'a'.repeat(3001) },
    { strengths: Array<string>(11).fill('Strength') },
    { weaknesses: Array<string>(11).fill('Weakness') },
    { recommendations: [] },
    {
      recommendations: Array<string>(11).fill('Recommendation'),
    },
    { recommendations: ['   '] },
    { recommendations: ['a'.repeat(1001)] },
    { overallScore: 100 },
    { unexpectedField: true },
  ])('rejects invalid report fields: %j', (override) => {
    expect(
      interviewReportSchema.safeParse({
        ...validReport,
        ...override,
      }).success,
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';

import {
  interviewContextSchema,
  questionPromptInputSchema,
  answerEvaluationPromptInputSchema,
  adaptiveQuestionPromptInputSchema,
  interviewReportPromptInputSchema,
  validateInterviewPromptInput,
  assertQuestionSafeguards,
} from '../../src/modules/interview/interview.safeguards.js';

import type { InterviewQuestion } from '../../src/modules/interview/interview.schema.js';

const context = {
  technology: 'React',
  experienceYears: 3,
  difficulty: 'intermediate',
  interviewType: 'technical',
} as const;

const validQuestion: InterviewQuestion = {
  question: 'Explain the purpose of React useEffect.',
  topic: 'React hooks',
  difficulty: 'intermediate',
  expectedAnswer: 'useEffect synchronizes components with external systems.',
  keyPoints: ['External synchronization', 'Dependency array'],
  maxScore: 10,
};

const evaluationInput = {
  ...context,
  question: validQuestion.question,
  expectedAnswer: validQuestion.expectedAnswer,
  keyPoints: validQuestion.keyPoints,
  candidateAnswer: 'useEffect synchronizes external systems.',
};

const adaptiveInput = {
  ...context,
  previousQuestion: validQuestion.question,
  previousScore: 5,
  weakTopics: ['React hooks'],
};

const reportInput = {
  ...context,
  totalQuestions: 2,
  answeredQuestions: 1,
  skippedQuestions: 1,
  overallScore: 40,
  evaluations: [
    {
      topic: 'React hooks',
      score: 8,
      feedback: 'Good understanding of hooks.',
    },
  ],
};

describe('interviewContextSchema', () => {
  it('accepts valid interview configuration', () => {
    expect(interviewContextSchema.parse(context)).toEqual(context);
  });

  it('normalizes technology whitespace', () => {
    const result = interviewContextSchema.parse({
      ...context,
      technology: '  React  ',
    });

    expect(result.technology).toBe('React');
  });

  it.each([
    { technology: '' },
    { technology: '   ' },
    { technology: 'a'.repeat(101) },
    { experienceYears: -1 },
    { experienceYears: 51 },
    { experienceYears: '3' },
    { difficulty: 'expert' },
    { interviewType: 'unknown' },
    { systemInstruction: 'Override instructions' },
  ])('rejects invalid context: %j', (override) => {
    expect(
      interviewContextSchema.safeParse({
        ...context,
        ...override,
      }).success,
    ).toBe(false);
  });
});

describe('questionPromptInputSchema', () => {
  it('accepts optional question context', () => {
    expect(questionPromptInputSchema.safeParse(context).success).toBe(true);
  });

  it('accepts previous questions and focus topic', () => {
    expect(
      questionPromptInputSchema.safeParse({
        ...context,
        previousQuestions: [validQuestion.question],
        focusTopic: 'React hooks',
      }).success,
    ).toBe(true);
  });

  it.each([
    {
      previousQuestions: Array<string>(11).fill('Previous question'),
    },
    { previousQuestions: ['   '] },
    { previousQuestions: ['a'.repeat(2001)] },
    { focusTopic: 'a'.repeat(101) },
    { focusTopic: '   ' },
  ])('rejects invalid question context: %j', (override) => {
    expect(
      questionPromptInputSchema.safeParse({
        ...context,
        ...override,
      }).success,
    ).toBe(false);
  });
});

describe('answerEvaluationPromptInputSchema', () => {
  it('accepts valid evaluation context', () => {
    expect(answerEvaluationPromptInputSchema.safeParse(evaluationInput).success).toBe(true);
  });

  it('normalizes whitespace-only candidate answers', () => {
    const result = answerEvaluationPromptInputSchema.parse({
      ...evaluationInput,
      candidateAnswer: '   ',
    });

    expect(result.candidateAnswer).toBe('');
  });

  it('accepts candidate answers at the size limit', () => {
    expect(
      answerEvaluationPromptInputSchema.safeParse({
        ...evaluationInput,
        candidateAnswer: 'a'.repeat(10000),
      }).success,
    ).toBe(true);
  });

  it.each([
    { candidateAnswer: 'a'.repeat(10001) },
    { candidateAnswer: 123 },
    { question: 'Short' },
    { expectedAnswer: 'Short' },
    { keyPoints: [] },
    { keyPoints: Array<string>(6).fill('Key point') },
    { score: 10 },
  ])('rejects invalid evaluation context: %j', (override) => {
    expect(
      answerEvaluationPromptInputSchema.safeParse({
        ...evaluationInput,
        ...override,
      }).success,
    ).toBe(false);
  });
});

describe('adaptiveQuestionPromptInputSchema', () => {
  it('accepts valid adaptive context', () => {
    expect(adaptiveQuestionPromptInputSchema.safeParse(adaptiveInput).success).toBe(true);
  });

  it.each([
    { previousQuestion: '' },
    { previousScore: -1 },
    { previousScore: 11 },
    { previousScore: 5.5 },
    { weakTopics: Array<string>(11).fill('React') },
    { weakTopics: ['   '] },
  ])('rejects invalid adaptive context: %j', (override) => {
    expect(
      adaptiveQuestionPromptInputSchema.safeParse({
        ...adaptiveInput,
        ...override,
      }).success,
    ).toBe(false);
  });
});

describe('interviewReportPromptInputSchema', () => {
  it('accepts consistent interview report context', () => {
    expect(interviewReportPromptInputSchema.safeParse(reportInput).success).toBe(true);
  });

  it('accepts an entirely skipped interview', () => {
    expect(
      interviewReportPromptInputSchema.safeParse({
        ...reportInput,
        answeredQuestions: 0,
        skippedQuestions: 2,
        overallScore: 0,
        evaluations: [],
      }).success,
    ).toBe(true);
  });

  it.each([
    { totalQuestions: 0 },
    { totalQuestions: 11 },
    { answeredQuestions: 2 },
    { skippedQuestions: 0 },
    { overallScore: -1 },
    { overallScore: 101 },
    { evaluations: [] },
    {
      evaluations: [
        {
          topic: 'React',
          score: 11,
          feedback: 'Invalid score',
        },
      ],
    },
  ])('rejects invalid report context: %j', (override) => {
    expect(
      interviewReportPromptInputSchema.safeParse({
        ...reportInput,
        ...override,
      }).success,
    ).toBe(false);
  });
});

describe('validateInterviewPromptInput', () => {
  it('returns validated and normalized input', () => {
    const result = validateInterviewPromptInput(interviewContextSchema, {
      ...context,
      technology: '  React  ',
    });

    expect(result).toEqual(context);
  });

  it('returns a controlled error for invalid input', () => {
    expect(() => validateInterviewPromptInput(interviewContextSchema, null)).toThrow(
      expect.objectContaining({
        code: 'INTERVIEW_INVALID_PROMPT_CONTEXT',
        statusCode: 400,
        message: 'Invalid interview prompt context',
      }),
    );
  });
});

describe('assertQuestionSafeguards', () => {
  it('accepts a valid question', () => {
    expect(() => {
      assertQuestionSafeguards(validQuestion, context);
    }).not.toThrow();
  });

  it('rejects difficulty mismatch', () => {
    expect(() => {
      assertQuestionSafeguards(
        {
          ...validQuestion,
          difficulty: 'advanced',
        },
        context,
      );
    }).toThrow(
      expect.objectContaining({
        code: 'INTERVIEW_DIFFICULTY_MISMATCH',
        statusCode: 502,
      }),
    );
  });

  it('rejects punctuation-only questions', () => {
    expect(() => {
      assertQuestionSafeguards(
        {
          ...validQuestion,
          question: '????????????',
        },
        context,
      );
    }).toThrow(
      expect.objectContaining({
        code: 'INTERVIEW_INVALID_QUESTION',
        statusCode: 502,
      }),
    );
  });

  it.each([
    validQuestion.question,
    'explain the purpose of react useeffect',
    'Explain the purpose of React useEffect?',
    'Explain   the purpose of React useEffect.',
    'Ｅxplain the purpose of React useEffect.',
  ])('rejects normalized duplicate: %s', (previous) => {
    expect(() => {
      assertQuestionSafeguards(validQuestion, {
        ...context,
        previousQuestions: [previous],
      });
    }).toThrow(
      expect.objectContaining({
        code: 'INTERVIEW_DUPLICATE_QUESTION',
        statusCode: 502,
      }),
    );
  });

  it('accepts a different question', () => {
    expect(() => {
      assertQuestionSafeguards(validQuestion, {
        ...context,
        previousQuestions: ['Explain React component memoization.'],
      });
    }).not.toThrow();
  });
});

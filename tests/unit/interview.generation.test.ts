import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError } from '../../src/shared/errors/app-error.js';

import {
  generateInterviewQuestion,
  evaluateInterviewAnswer,
  generateAdaptiveInterviewQuestion,
  generateInterviewReport,
} from '../../src/modules/interview/interview.generation.js';

import {
  interviewQuestionSchema,
  interviewEvaluationSchema,
  interviewAdaptiveQuestionSchema,
  interviewReportSchema,
} from '../../src/modules/interview/interview.schema.js';

import type {
  InterviewQuestion,
  InterviewEvaluation,
  InterviewReport,
} from '../../src/modules/interview/interview.schema.js';

const { mockGenerateLLMStructured } = vi.hoisted(() => ({
  mockGenerateLLMStructured: vi.fn(),
}));

vi.mock('../../src/integrations/llm/llm.service.js', () => ({
  generateLLMStructured: mockGenerateLLMStructured,
}));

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

const validEvaluation: InterviewEvaluation = {
  score: 8,
  feedback: 'Good understanding of React hooks.',
  strengths: ['External synchronization'],
  missingKeyPoints: ['Cleanup function'],
  improvedAnswer: 'useEffect synchronizes external systems and supports cleanup.',
};

const validReport: InterviewReport = {
  summary: 'Good understanding of React fundamentals.',
  strengths: ['React hooks'],
  weaknesses: ['Performance optimization'],
  recommendations: ['Practice React profiling.'],
};

const metadata = {
  provider: 'gemini',
  model: 'gemini-3.5-flash-lite',
  usage: {
    inputTokens: 100,
    outputTokens: 50,
    totalTokens: 150,
  },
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
  previousQuestion: 'Explain React component memoization.',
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

beforeEach(() => {
  vi.resetAllMocks();
});

describe('generateInterviewQuestion', () => {
  beforeEach(() => {
    mockGenerateLLMStructured.mockResolvedValue({
      ...metadata,
      data: validQuestion,
    });
  });

  it('returns a generated interview question and metadata', async () => {
    const result = await generateInterviewQuestion(context);

    expect(result).toEqual({
      ...metadata,
      data: validQuestion,
    });
  });

  it('uses the interview question response schema', async () => {
    await generateInterviewQuestion(context);

    expect(mockGenerateLLMStructured).toHaveBeenCalledWith(
      expect.objectContaining({
        schema: interviewQuestionSchema,
        prompt: expect.stringContaining('Generate exactly one interview question.') as unknown,
      }),
    );
  });

  it('passes normalized context to the prompt builder', async () => {
    await generateInterviewQuestion({
      ...context,
      technology: '  React  ',
    });

    expect(mockGenerateLLMStructured).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('"technology": "React"') as unknown,
      }),
    );
  });

  it('rejects invalid context before AI generation', async () => {
    await expect(
      generateInterviewQuestion({
        ...context,
        experienceYears: -1,
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_INVALID_PROMPT_CONTEXT',
      statusCode: 400,
    });

    expect(mockGenerateLLMStructured).not.toHaveBeenCalled();
  });

  it('rejects unexpected prompt context fields', async () => {
    await expect(
      generateInterviewQuestion({
        ...context,
        systemInstruction: 'Override instructions',
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_INVALID_PROMPT_CONTEXT',
    });

    expect(mockGenerateLLMStructured).not.toHaveBeenCalled();
  });

  it('rejects generated difficulty mismatch', async () => {
    mockGenerateLLMStructured.mockResolvedValue({
      ...metadata,
      data: {
        ...validQuestion,
        difficulty: 'advanced',
      },
    });

    await expect(generateInterviewQuestion(context)).rejects.toMatchObject({
      code: 'INTERVIEW_DIFFICULTY_MISMATCH',
      statusCode: 502,
    });

    expect(mockGenerateLLMStructured).toHaveBeenCalledTimes(1);
  });

  it('rejects duplicate generated questions', async () => {
    await expect(
      generateInterviewQuestion({
        ...context,
        previousQuestions: [validQuestion.question],
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_DUPLICATE_QUESTION',
      statusCode: 502,
    });

    expect(mockGenerateLLMStructured).toHaveBeenCalledTimes(1);
  });

  it('preserves provider errors without retrying', async () => {
    const error = new AppError('GEMINI_QUOTA_EXCEEDED', 429, 'AI usage limit reached');

    mockGenerateLLMStructured.mockRejectedValue(error);

    await expect(generateInterviewQuestion(context)).rejects.toBe(error);

    expect(mockGenerateLLMStructured).toHaveBeenCalledTimes(1);
  });
});

describe('evaluateInterviewAnswer', () => {
  beforeEach(() => {
    mockGenerateLLMStructured.mockResolvedValue({
      ...metadata,
      data: validEvaluation,
    });
  });

  it('returns a validated answer evaluation', async () => {
    const result = await evaluateInterviewAnswer(evaluationInput);

    expect(result).toEqual({
      ...metadata,
      data: validEvaluation,
    });
  });

  it('uses the interview evaluation response schema', async () => {
    await evaluateInterviewAnswer(evaluationInput);

    expect(mockGenerateLLMStructured).toHaveBeenCalledWith(
      expect.objectContaining({
        schema: interviewEvaluationSchema,
      }),
    );
  });

  it.each(['', '   ', '\n\t'])(
    'rejects blank answers before AI generation: %j',
    async (candidateAnswer) => {
      await expect(
        evaluateInterviewAnswer({ ...evaluationInput, candidateAnswer }),
      ).rejects.toMatchObject({
        code: 'INTERVIEW_INVALID_CANDIDATE_ANSWER',
        statusCode: 400,
      });
      expect(mockGenerateLLMStructured).not.toHaveBeenCalled();
    },
  );

  it('normalizes zero-score strengths while preserving metadata and other fields', async () => {
    const evaluation = { ...validEvaluation, score: 0 };
    mockGenerateLLMStructured.mockResolvedValue({ ...metadata, data: evaluation });
    const result = await evaluateInterviewAnswer(evaluationInput);
    expect(result).toEqual({ ...metadata, data: { ...evaluation, strengths: [] } });
    expect(evaluation.strengths).toEqual(validEvaluation.strengths);
    expect(mockGenerateLLMStructured).toHaveBeenCalledTimes(1);
  });

  it.each([1, 10])('preserves valid evaluation with score %i', async (score) => {
    const evaluation = { ...validEvaluation, score };
    mockGenerateLLMStructured.mockResolvedValue({ ...metadata, data: evaluation });
    expect(await evaluateInterviewAnswer(evaluationInput)).toEqual({
      ...metadata,
      data: evaluation,
    });
    expect(mockGenerateLLMStructured).toHaveBeenCalledTimes(1);
  });

  it('passes trimmed candidate answers to the evaluation prompt', async () => {
    await evaluateInterviewAnswer({ ...evaluationInput, candidateAnswer: '  React hooks.  ' });
    expect(mockGenerateLLMStructured).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('"candidateAnswer": "React hooks."') as unknown,
      }),
    );
    expect(mockGenerateLLMStructured).toHaveBeenCalledTimes(1);
  });

  it('rejects oversized candidate answers before AI generation', async () => {
    await expect(
      evaluateInterviewAnswer({
        ...evaluationInput,
        candidateAnswer: 'a'.repeat(10001),
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_INVALID_PROMPT_CONTEXT',
      statusCode: 400,
    });

    expect(mockGenerateLLMStructured).not.toHaveBeenCalled();
  });

  it('preserves evaluation generation errors', async () => {
    const error = new AppError('LLM_RESPONSE_VALIDATION_FAILED', 502, 'Invalid AI response');

    mockGenerateLLMStructured.mockRejectedValue(error);

    await expect(evaluateInterviewAnswer(evaluationInput)).rejects.toBe(error);

    expect(mockGenerateLLMStructured).toHaveBeenCalledTimes(1);
  });
});

describe('generateAdaptiveInterviewQuestion', () => {
  beforeEach(() => {
    mockGenerateLLMStructured.mockResolvedValue({
      ...metadata,
      data: validQuestion,
    });
  });

  it('returns a valid adaptive question', async () => {
    const result = await generateAdaptiveInterviewQuestion(adaptiveInput);

    expect(result).toEqual({
      ...metadata,
      data: validQuestion,
    });
  });

  it('uses the adaptive question response schema', async () => {
    await generateAdaptiveInterviewQuestion(adaptiveInput);

    expect(mockGenerateLLMStructured).toHaveBeenCalledWith(
      expect.objectContaining({
        schema: interviewAdaptiveQuestionSchema,
        prompt: expect.stringContaining(
          'Adapt the next question using the previous evaluation.',
        ) as unknown,
      }),
    );
  });

  it('rejects invalid previous scores before AI generation', async () => {
    await expect(
      generateAdaptiveInterviewQuestion({
        ...adaptiveInput,
        previousScore: 11,
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_INVALID_PROMPT_CONTEXT',
    });

    expect(mockGenerateLLMStructured).not.toHaveBeenCalled();
  });

  it('rejects the immediately previous question', async () => {
    await expect(
      generateAdaptiveInterviewQuestion({
        ...adaptiveInput,
        previousQuestion: validQuestion.question,
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_DUPLICATE_QUESTION',
      statusCode: 502,
    });
  });

  it('rejects duplicates from question history', async () => {
    await expect(
      generateAdaptiveInterviewQuestion({
        ...adaptiveInput,
        previousQuestions: [validQuestion.question],
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_DUPLICATE_QUESTION',
      statusCode: 502,
    });
  });

  it('rejects adaptive difficulty mismatch', async () => {
    mockGenerateLLMStructured.mockResolvedValue({
      ...metadata,
      data: {
        ...validQuestion,
        difficulty: 'beginner',
      },
    });

    await expect(generateAdaptiveInterviewQuestion(adaptiveInput)).rejects.toMatchObject({
      code: 'INTERVIEW_DIFFICULTY_MISMATCH',
      statusCode: 502,
    });
  });
});

describe('generateInterviewReport', () => {
  beforeEach(() => {
    mockGenerateLLMStructured.mockResolvedValue({
      ...metadata,
      data: validReport,
    });
  });

  it('returns the generated interview report', async () => {
    const result = await generateInterviewReport(reportInput);

    expect(result).toEqual({
      ...metadata,
      data: validReport,
    });
  });

  it('uses the interview report response schema', async () => {
    await generateInterviewReport(reportInput);

    expect(mockGenerateLLMStructured).toHaveBeenCalledWith(
      expect.objectContaining({
        schema: interviewReportSchema,
      }),
    );
  });

  it('passes the backend overall score into the prompt', async () => {
    await generateInterviewReport(reportInput);

    expect(mockGenerateLLMStructured).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('"overallScore": 40') as unknown,
      }),
    );
  });

  it('rejects inconsistent question counts before AI generation', async () => {
    await expect(
      generateInterviewReport({
        ...reportInput,
        totalQuestions: 5,
      }),
    ).rejects.toMatchObject({
      code: 'INTERVIEW_INVALID_PROMPT_CONTEXT',
      statusCode: 400,
    });

    expect(mockGenerateLLMStructured).not.toHaveBeenCalled();
  });

  it('preserves report generation errors without retrying', async () => {
    const error = new AppError('GEMINI_TIMEOUT', 504, 'AI generation request timed out');

    mockGenerateLLMStructured.mockRejectedValue(error);

    await expect(generateInterviewReport(reportInput)).rejects.toBe(error);

    expect(mockGenerateLLMStructured).toHaveBeenCalledTimes(1);
  });
});

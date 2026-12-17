import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import {
  extractInterviewPerformance,
  WEAK_TOPIC_SCORE_THRESHOLD,
} from '../../src/modules/interview/interview.performance.js';

import type { InterviewQuestionDocument } from '../../src/modules/interview/interview.types.js';

function createQuestion(
  overrides: Partial<InterviewQuestionDocument> = {},
): InterviewQuestionDocument {
  const generatedAt = new Date('2026-12-17T10:00:00.000Z');

  return {
    _id: new Types.ObjectId(),
    questionNumber: 1,
    question: 'Explain the purpose of React hooks.',
    topic: 'React Hooks',
    difficulty: 'intermediate',
    expectedAnswer: 'Hooks provide access to React component features.',
    keyPoints: ['State management', 'Lifecycle synchronization'],
    maxScore: 10,
    status: 'pending',
    generatedAt,
    generationMetadata: {
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      promptVersion: '1.1.0',
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150,
      },
      durationMs: 1000,
      generatedAt,
    },
    ...overrides,
  };
}

function createAnsweredQuestion(
  topic: string,
  score: number,
  questionNumber = 1,
): InterviewQuestionDocument {
  const question = createQuestion({
    topic,
    questionNumber,
    question: `Explain concept ${String(questionNumber)} in ${topic}.`,
  });

  const answeredAt = new Date('2026-12-17T10:01:00.000Z');

  return {
    ...question,
    status: 'answered',
    candidateAnswer: 'Candidate technical explanation.',
    answeredAt,
    evaluation: {
      score,
      feedback: 'Practice the relevant technical concepts.',
      strengths: score > 0 ? ['Technical understanding'] : [],
      missingKeyPoints: [],
      improvedAnswer: 'A complete technical explanation.',
    },
    evaluationMetadata: {
      ...question.generationMetadata,
      generatedAt: answeredAt,
    },
  };
}

function createSkippedQuestion(topic: string, questionNumber = 1): InterviewQuestionDocument {
  return createQuestion({
    topic,
    questionNumber,
    question: `Explain skipped concept ${String(questionNumber)}.`,
    status: 'skipped',
    skippedAt: new Date('2026-12-17T10:01:00.000Z'),
  });
}

describe('extractInterviewPerformance', () => {
  it('uses a weak topic threshold of six', () => {
    expect(WEAK_TOPIC_SCORE_THRESHOLD).toBe(6);
  });

  it('returns empty performance for an empty question history', () => {
    expect(extractInterviewPerformance([])).toEqual({
      previousQuestions: [],
      answeredQuestions: 0,
      skippedQuestions: 0,
      latestEvaluatedQuestion: null,
      topicAssessments: [],
      weakTopics: [],
    });
  });

  it('includes pending questions in question history', () => {
    const question = createQuestion();

    const result = extractInterviewPerformance([question]);

    expect(result.previousQuestions).toEqual([question.question]);
    expect(result.answeredQuestions).toBe(0);
    expect(result.skippedQuestions).toBe(0);
    expect(result.latestEvaluatedQuestion).toBeNull();
    expect(result.topicAssessments).toEqual([]);
  });

  it('extracts performance from a single answered question', () => {
    const question = createAnsweredQuestion('React Hooks', 8);

    const result = extractInterviewPerformance([question]);

    expect(result.answeredQuestions).toBe(1);
    expect(result.latestEvaluatedQuestion).toEqual({
      question: question.question,
      topic: 'React Hooks',
      score: 8,
    });

    expect(result.topicAssessments).toEqual([
      {
        topic: 'React Hooks',
        answeredQuestions: 1,
        totalScore: 8,
        averageScore: 8,
      },
    ]);
  });

  it('identifies the latest evaluated question', () => {
    const first = createAnsweredQuestion('React Hooks', 3, 1);
    const second = createAnsweredQuestion('Redux', 8, 2);

    const result = extractInterviewPerformance([first, second]);

    expect(result.latestEvaluatedQuestion).toEqual({
      question: second.question,
      topic: 'Redux',
      score: 8,
    });
  });

  it('preserves the latest evaluation after a skipped question', () => {
    const answered = createAnsweredQuestion('React Hooks', 4, 1);
    const skipped = createSkippedQuestion('Redux', 2);

    const result = extractInterviewPerformance([answered, skipped]);

    expect(result.latestEvaluatedQuestion).toEqual({
      question: answered.question,
      topic: 'React Hooks',
      score: 4,
    });

    expect(result.skippedQuestions).toBe(1);
  });

  it('preserves the latest evaluation after a pending question', () => {
    const answered = createAnsweredQuestion('React Hooks', 7, 1);

    const pending = createQuestion({
      questionNumber: 2,
      topic: 'Redux',
    });

    const result = extractInterviewPerformance([answered, pending]);

    expect(result.latestEvaluatedQuestion?.score).toBe(7);
    expect(result.answeredQuestions).toBe(1);
  });

  it('calculates the average score for repeated topics', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React Hooks', 3, 1),
      createAnsweredQuestion('React Hooks', 5, 2),
      createAnsweredQuestion('React Hooks', 7, 3),
    ]);

    expect(result.topicAssessments).toEqual([
      {
        topic: 'React Hooks',
        answeredQuestions: 3,
        totalScore: 15,
        averageScore: 5,
      },
    ]);

    expect(result.weakTopics).toEqual(['React Hooks']);
  });

  it('preserves fractional average scores', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React Hooks', 5, 1),
      createAnsweredQuestion('React Hooks', 6, 2),
    ]);

    expect(result.topicAssessments[0]?.averageScore).toBe(5.5);
    expect(result.weakTopics).toEqual(['React Hooks']);
  });

  it.each([0, 1, 2, 3, 4, 5])('classifies score %i as weak', (score) => {
    const result = extractInterviewPerformance([createAnsweredQuestion('React Hooks', score)]);

    expect(result.weakTopics).toEqual(['React Hooks']);
  });

  it.each([6, 7, 8, 9, 10])('does not classify score %i as weak', (score) => {
    const result = extractInterviewPerformance([createAnsweredQuestion('React Hooks', score)]);

    expect(result.weakTopics).toEqual([]);
  });

  it('does not classify an average of exactly six as weak', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React Hooks', 4, 1),
      createAnsweredQuestion('React Hooks', 8, 2),
    ]);

    expect(result.topicAssessments[0]?.averageScore).toBe(6);
    expect(result.weakTopics).toEqual([]);
  });

  it('groups topics regardless of capitalization', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React Hooks', 4, 1),
      createAnsweredQuestion('react hooks', 6, 2),
      createAnsweredQuestion('REACT HOOKS', 5, 3),
    ]);

    expect(result.topicAssessments).toEqual([
      {
        topic: 'React Hooks',
        answeredQuestions: 3,
        totalScore: 15,
        averageScore: 5,
      },
    ]);
  });

  it('normalizes topic whitespace for grouping', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React Hooks', 4, 1),
      createAnsweredQuestion('  React   Hooks  ', 6, 2),
      createAnsweredQuestion('React\tHooks', 5, 3),
    ]);

    expect(result.topicAssessments).toHaveLength(1);
    expect(result.topicAssessments[0]?.averageScore).toBe(5);
  });

  it('normalizes Unicode compatibility characters', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React', 4, 1),
      createAnsweredQuestion('Ｒｅａｃｔ', 6, 2),
    ]);

    expect(result.topicAssessments).toHaveLength(1);
    expect(result.topicAssessments[0]?.averageScore).toBe(5);
  });

  it('trims the displayed topic name', () => {
    const result = extractInterviewPerformance([createAnsweredQuestion('  React Hooks  ', 3)]);

    expect(result.weakTopics).toEqual(['React Hooks']);
  });

  it('does not merge semantically similar but distinct topics', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React Hooks', 4, 1),
      createAnsweredQuestion('React Hook Fundamentals', 5, 2),
    ]);

    expect(result.topicAssessments).toHaveLength(2);
  });

  it('sorts topic assessments from lowest to highest average score', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('Redux', 8, 1),
      createAnsweredQuestion('React Hooks', 5, 2),
      createAnsweredQuestion('Performance', 2, 3),
    ]);

    expect(result.topicAssessments.map((assessment) => assessment.topic)).toEqual([
      'Performance',
      'React Hooks',
      'Redux',
    ]);
  });

  it('sorts weak topics from weakest to strongest', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React Hooks', 5, 1),
      createAnsweredQuestion('Redux', 2, 2),
      createAnsweredQuestion('Performance', 4, 3),
    ]);

    expect(result.weakTopics).toEqual(['Redux', 'Performance', 'React Hooks']);
  });

  it('preserves encounter order for equal average scores', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('Redux', 4, 1),
      createAnsweredQuestion('React Hooks', 4, 2),
    ]);

    expect(result.weakTopics).toEqual(['Redux', 'React Hooks']);
  });

  it('excludes skipped questions from topic scoring', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React Hooks', 8, 1),
      createSkippedQuestion('React Hooks', 2),
    ]);

    expect(result.answeredQuestions).toBe(1);
    expect(result.skippedQuestions).toBe(1);
    expect(result.topicAssessments[0]?.averageScore).toBe(8);
    expect(result.weakTopics).toEqual([]);
  });

  it('does not classify skipped-only topics as weak', () => {
    const result = extractInterviewPerformance([
      createSkippedQuestion('React Hooks', 1),
      createSkippedQuestion('Redux', 2),
    ]);

    expect(result.answeredQuestions).toBe(0);
    expect(result.skippedQuestions).toBe(2);
    expect(result.latestEvaluatedQuestion).toBeNull();
    expect(result.topicAssessments).toEqual([]);
    expect(result.weakTopics).toEqual([]);
  });

  it('excludes pending questions from topic scoring', () => {
    const result = extractInterviewPerformance([
      createAnsweredQuestion('React Hooks', 8, 1),
      createQuestion({
        topic: 'React Hooks',
        questionNumber: 2,
      }),
    ]);

    expect(result.topicAssessments[0]?.answeredQuestions).toBe(1);
    expect(result.topicAssessments[0]?.averageScore).toBe(8);
  });

  it('ignores answered questions without evaluation data defensively', () => {
    const result = extractInterviewPerformance([
      createQuestion({
        status: 'answered',
      }),
    ]);

    expect(result.answeredQuestions).toBe(0);
    expect(result.latestEvaluatedQuestion).toBeNull();
    expect(result.topicAssessments).toEqual([]);
    expect(result.previousQuestions).toHaveLength(1);
  });

  it('preserves all question texts in their original order', () => {
    const questions = [
      createAnsweredQuestion('React Hooks', 4, 1),
      createSkippedQuestion('Redux', 2),
      createQuestion({
        questionNumber: 3,
        question: 'Explain React memoization.',
      }),
    ];

    const result = extractInterviewPerformance(questions);

    expect(result.previousQuestions).toEqual(questions.map((question) => question.question));
  });

  it('extracts mixed interview performance correctly', () => {
    const questions = [
      createAnsweredQuestion('React Hooks', 3, 1),
      createAnsweredQuestion('Redux', 8, 2),
      createAnsweredQuestion('React Hooks', 5, 3),
      createSkippedQuestion('Performance', 4),
      createQuestion({
        questionNumber: 5,
        topic: 'Testing',
      }),
    ];

    const result = extractInterviewPerformance(questions);

    expect(result.previousQuestions).toHaveLength(5);
    expect(result.answeredQuestions).toBe(3);
    expect(result.skippedQuestions).toBe(1);
    expect(result.latestEvaluatedQuestion?.score).toBe(5);
    expect(result.weakTopics).toEqual(['React Hooks']);

    expect(result.topicAssessments).toEqual([
      {
        topic: 'React Hooks',
        answeredQuestions: 2,
        totalScore: 8,
        averageScore: 4,
      },
      {
        topic: 'Redux',
        answeredQuestions: 1,
        totalScore: 8,
        averageScore: 8,
      },
    ]);
  });

  it('supports the maximum configured question history', () => {
    const questions = Array.from({ length: 10 }, (_, index) =>
      createAnsweredQuestion('React Hooks', index + 1, index + 1),
    );

    const result = extractInterviewPerformance(questions);

    expect(result.previousQuestions).toHaveLength(10);
    expect(result.answeredQuestions).toBe(10);
    expect(result.latestEvaluatedQuestion?.score).toBe(10);
    expect(result.topicAssessments[0]?.totalScore).toBe(55);
    expect(result.topicAssessments[0]?.averageScore).toBe(5.5);
  });

  it('does not mutate the supplied question history', () => {
    const questions = [
      createAnsweredQuestion('React Hooks', 4, 1),
      createAnsweredQuestion('Redux', 8, 2),
      createSkippedQuestion('Performance', 3),
    ];

    const original = structuredClone(questions);

    extractInterviewPerformance(questions);

    expect(structuredClone(questions)).toEqual(original);
  });

  it('returns independent results across repeated calls', () => {
    const questions = [createAnsweredQuestion('React Hooks', 4)];

    const first = extractInterviewPerformance(questions);
    const second = extractInterviewPerformance(questions);

    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(first.topicAssessments).not.toBe(second.topicAssessments);
    expect(first.weakTopics).not.toBe(second.weakTopics);
    expect(first.previousQuestions).not.toBe(second.previousQuestions);
  });
});

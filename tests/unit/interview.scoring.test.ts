import { describe, expect, it } from 'vitest';

import {
  calculateInterviewReportPerformance,
  type InterviewScoringQuestion,
} from '../../src/modules/interview/interview.scoring.js';

function answered(topic: string, score: number): InterviewScoringQuestion {
  return {
    topic,
    maxScore: 10,
    status: 'answered',
    evaluation: {
      score,
      feedback: 'Candidate evaluation.',
      strengths: score === 0 ? [] : ['Correct concept'],
      missingKeyPoints: ['Additional explanation'],
      improvedAnswer: 'A more complete explanation.',
    },
  };
}

function skipped(topic: string): InterviewScoringQuestion {
  return {
    topic,
    maxScore: 10,
    status: 'skipped',
  };
}

describe('calculateInterviewReportPerformance', () => {
  it('returns zero performance for an empty question history', () => {
    expect(calculateInterviewReportPerformance([])).toEqual({
      totalQuestions: 0,
      answeredQuestions: 0,
      skippedQuestions: 0,
      earnedScore: 0,
      maximumScore: 0,
      overallScore: 0,
      topicPerformance: [],
    });
  });

  it('calculates scores from stored evaluations', () => {
    const result = calculateInterviewReportPerformance([
      answered('Hooks', 8),
      answered('Hooks', 9),
    ]);

    expect(result).toEqual({
      totalQuestions: 2,
      answeredQuestions: 2,
      skippedQuestions: 0,
      earnedScore: 17,
      maximumScore: 20,
      overallScore: 85,
      topicPerformance: [
        {
          topic: 'Hooks',
          totalQuestions: 2,
          answeredQuestions: 2,
          skippedQuestions: 0,
          earnedScore: 17,
          maximumScore: 20,
          percentage: 85,
        },
      ],
    });
  });

  it('includes skipped questions in the maximum score', () => {
    const result = calculateInterviewReportPerformance([answered('Hooks', 8), skipped('Hooks')]);

    expect(result).toEqual({
      totalQuestions: 2,
      answeredQuestions: 1,
      skippedQuestions: 1,
      earnedScore: 8,
      maximumScore: 20,
      overallScore: 40,
      topicPerformance: [
        {
          topic: 'Hooks',
          totalQuestions: 2,
          answeredQuestions: 1,
          skippedQuestions: 1,
          earnedScore: 8,
          maximumScore: 20,
          percentage: 40,
        },
      ],
    });
  });

  it('returns zero overall score when all questions are skipped', () => {
    const result = calculateInterviewReportPerformance([skipped('Hooks'), skipped('Components')]);

    expect(result).toMatchObject({
      totalQuestions: 2,
      answeredQuestions: 0,
      skippedQuestions: 2,
      earnedScore: 0,
      maximumScore: 20,
      overallScore: 0,
    });
  });

  it('counts an evaluated zero score as an answered question', () => {
    const result = calculateInterviewReportPerformance([answered('Hooks', 0)]);

    expect(result).toMatchObject({
      answeredQuestions: 1,
      skippedQuestions: 0,
      earnedScore: 0,
      maximumScore: 10,
      overallScore: 0,
    });
  });

  it('calculates independent topic performance', () => {
    const result = calculateInterviewReportPerformance([
      answered('Hooks', 8),
      answered('Components', 10),
      skipped('Hooks'),
    ]);

    expect(result.topicPerformance).toEqual([
      {
        topic: 'Hooks',
        totalQuestions: 2,
        answeredQuestions: 1,
        skippedQuestions: 1,
        earnedScore: 8,
        maximumScore: 20,
        percentage: 40,
      },
      {
        topic: 'Components',
        totalQuestions: 1,
        answeredQuestions: 1,
        skippedQuestions: 0,
        earnedScore: 10,
        maximumScore: 10,
        percentage: 100,
      },
    ]);

    expect(result.overallScore).toBe(60);
  });

  it('rounds percentages to two decimal places', () => {
    const result = calculateInterviewReportPerformance([
      answered('Hooks', 7),
      skipped('Hooks'),
      skipped('Hooks'),
    ]);

    expect(result.overallScore).toBe(23.33);
    expect(result.topicPerformance[0]?.percentage).toBe(23.33);
  });

  it('preserves exact stored topic names for report integrity', () => {
    const result = calculateInterviewReportPerformance([
      answered('React Hooks', 8),
      answered('react hooks', 4),
    ]);

    expect(result.topicPerformance.map((topic) => topic.topic)).toEqual([
      'React Hooks',
      'react hooks',
    ]);
  });

  it('includes topics with only skipped questions', () => {
    const result = calculateInterviewReportPerformance([answered('Hooks', 10), skipped('State')]);

    expect(result.topicPerformance[1]).toEqual({
      topic: 'State',
      totalQuestions: 1,
      answeredQuestions: 0,
      skippedQuestions: 1,
      earnedScore: 0,
      maximumScore: 10,
      percentage: 0,
    });
  });

  it('does not count pending questions as resolved', () => {
    const result = calculateInterviewReportPerformance([
      answered('Hooks', 8),
      { topic: 'Hooks', status: 'pending', maxScore: 10 },
    ]);

    expect(result).toMatchObject({
      totalQuestions: 2,
      answeredQuestions: 1,
      skippedQuestions: 0,
      earnedScore: 8,
      maximumScore: 20,
    });
  });

  it('uses zero defensively for an answered question without evaluation', () => {
    const result = calculateInterviewReportPerformance([
      { topic: 'Hooks', status: 'answered', maxScore: 10 },
    ]);

    expect(result).toMatchObject({
      answeredQuestions: 1,
      earnedScore: 0,
      maximumScore: 10,
      overallScore: 0,
    });
  });

  it('does not mutate input or share topic performance objects across calls', () => {
    const questions = [answered('Hooks', 8), skipped('Hooks')];
    const original = structuredClone(questions);

    const first = calculateInterviewReportPerformance(questions);
    const second = calculateInterviewReportPerformance(questions);

    expect(questions).toEqual(original);
    expect(first).toEqual(second);
    expect(first.topicPerformance).not.toBe(second.topicPerformance);
    expect(first.topicPerformance[0]).not.toBe(second.topicPerformance[0]);
  });
});

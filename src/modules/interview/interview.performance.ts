import type { InterviewQuestionDocument } from './interview.types.js';

export const WEAK_TOPIC_SCORE_THRESHOLD = 6;

export interface InterviewTopicAssessment {
  topic: string;
  answeredQuestions: number;
  totalScore: number;
  averageScore: number;
}

export interface InterviewPerformanceContext {
  previousQuestions: string[];
  answeredQuestions: number;
  skippedQuestions: number;
  latestEvaluatedQuestion: {
    question: string;
    topic: string;
    score: number;
  } | null;
  topicAssessments: InterviewTopicAssessment[];
  weakTopics: string[];
}

function normalizeTopic(topic: string): string {
  return topic.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function extractInterviewPerformance(
  questions: readonly InterviewQuestionDocument[],
): InterviewPerformanceContext {
  const previousQuestions: string[] = [];

  const topicAssessments = new Map<string, InterviewTopicAssessment>();

  let answeredQuestions = 0;
  let skippedQuestions = 0;

  let latestEvaluatedQuestion: InterviewPerformanceContext['latestEvaluatedQuestion'] = null;

  for (const question of questions) {
    previousQuestions.push(question.question);

    if (question.status === 'skipped') {
      skippedQuestions += 1;
      continue;
    }

    if (question.status !== 'answered' || !question.evaluation) {
      continue;
    }

    answeredQuestions += 1;

    const score = question.evaluation.score;

    latestEvaluatedQuestion = {
      question: question.question,
      topic: question.topic,
      score,
    };

    const topicKey = normalizeTopic(question.topic);

    const existingAssessment = topicAssessments.get(topicKey);

    if (existingAssessment) {
      existingAssessment.answeredQuestions += 1;
      existingAssessment.totalScore += score;

      existingAssessment.averageScore =
        existingAssessment.totalScore / existingAssessment.answeredQuestions;
    } else {
      topicAssessments.set(topicKey, {
        topic: question.topic.trim(),
        answeredQuestions: 1,
        totalScore: score,
        averageScore: score,
      });
    }
  }

  const assessments = [...topicAssessments.values()].sort(
    (first, second) => first.averageScore - second.averageScore,
  );

  const weakTopics = assessments
    .filter((assessment) => assessment.averageScore < WEAK_TOPIC_SCORE_THRESHOLD)
    .map((assessment) => assessment.topic);

  return {
    previousQuestions,
    answeredQuestions,
    skippedQuestions,
    latestEvaluatedQuestion,
    topicAssessments: assessments,
    weakTopics,
  };
}

import type {
  InterviewQuestionDocument,
  InterviewReportDocument,
  InterviewTopicPerformance,
} from './interview.types.js';

export type InterviewScoringQuestion = Pick<
  InterviewQuestionDocument,
  'topic' | 'status' | 'maxScore' | 'evaluation'
>;

export type InterviewReportPerformance = Pick<
  InterviewReportDocument,
  | 'totalQuestions'
  | 'answeredQuestions'
  | 'skippedQuestions'
  | 'earnedScore'
  | 'maximumScore'
  | 'overallScore'
  | 'topicPerformance'
>;

function calculatePercentage(earnedScore: number, maximumScore: number): number {
  if (maximumScore === 0) {
    return 0;
  }

  return Math.round((earnedScore / maximumScore) * 10000) / 100;
}

export function calculateInterviewReportPerformance(
  questions: readonly InterviewScoringQuestion[],
): InterviewReportPerformance {
  let answeredQuestions = 0;
  let skippedQuestions = 0;
  let earnedScore = 0;
  let maximumScore = 0;

  const topicPerformance = new Map<string, InterviewTopicPerformance>();

  for (const question of questions) {
    const score = question.status === 'answered' ? (question.evaluation?.score ?? 0) : 0;

    if (question.status === 'answered') {
      answeredQuestions += 1;
    }

    if (question.status === 'skipped') {
      skippedQuestions += 1;
    }

    earnedScore += score;
    maximumScore += question.maxScore;

    // Report topics retain their stored names, matching session integrity rules.
    const topic = topicPerformance.get(question.topic) ?? {
      topic: question.topic,
      totalQuestions: 0,
      answeredQuestions: 0,
      skippedQuestions: 0,
      earnedScore: 0,
      maximumScore: 0,
      percentage: 0,
    };

    topic.totalQuestions += 1;
    topic.earnedScore += score;
    topic.maximumScore += question.maxScore;

    if (question.status === 'answered') {
      topic.answeredQuestions += 1;
    }

    if (question.status === 'skipped') {
      topic.skippedQuestions += 1;
    }

    topic.percentage = calculatePercentage(topic.earnedScore, topic.maximumScore);

    topicPerformance.set(question.topic, topic);
  }

  return {
    totalQuestions: questions.length,
    answeredQuestions,
    skippedQuestions,
    earnedScore,
    maximumScore,
    overallScore: calculatePercentage(earnedScore, maximumScore),
    topicPerformance: [...topicPerformance.values()],
  };
}

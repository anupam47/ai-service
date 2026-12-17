import { INTERVIEW_LIMITS } from './interview.constants.js';

import type {
  InterviewQuestionDocument,
  InterviewReportDocument,
  InterviewSession,
  InterviewTopicPerformance,
} from './interview.types.js';

export interface InterviewIntegrityIssue {
  path: string;
  message: string;
}

type IntegritySession = Pick<
  InterviewSession,
  | 'config'
  | 'status'
  | 'currentQuestionIndex'
  | 'questions'
  | 'report'
  | 'startedAt'
  | 'completedAt'
>;

type AddIssue = (path: string, message: string) => void;

function isPresent(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function calculatePercentage(earnedScore: number, maximumScore: number): number {
  if (maximumScore === 0) {
    return 0;
  }

  return Math.round((earnedScore / maximumScore) * 10000) / 100;
}

function percentagesMatch(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) < 0.000001;
}

// Question lifecycle integrity

function validateQuestionIntegrity(
  question: InterviewQuestionDocument,
  index: number,
  addIssue: AddIssue,
): void {
  const path = `questions.${String(index)}`;

  if (question.questionNumber !== index + 1) {
    addIssue(`${path}.questionNumber`, 'Question numbers must be sequential');
  }

  const hasAnswer = isPresent(question.candidateAnswer);

  const hasEvaluation = isPresent(question.evaluation);

  const hasEvaluationMetadata = isPresent(question.evaluationMetadata);

  const hasAnsweredAt = isPresent(question.answeredAt);

  const hasSkippedAt = isPresent(question.skippedAt);

  switch (question.status) {
    case 'pending': {
      if (hasAnswer || hasEvaluation || hasEvaluationMetadata || hasAnsweredAt || hasSkippedAt) {
        addIssue(`${path}.status`, 'Pending question cannot contain resolution data');
      }

      break;
    }

    case 'answered': {
      if (!question.candidateAnswer?.trim()) {
        addIssue(`${path}.candidateAnswer`, 'Answered question requires a non-empty answer');
      }

      if (!hasEvaluation) {
        addIssue(`${path}.evaluation`, 'Answered question requires an evaluation');
      }

      if (!hasEvaluationMetadata) {
        addIssue(`${path}.evaluationMetadata`, 'Answered question requires evaluation metadata');
      }

      if (!hasAnsweredAt) {
        addIssue(`${path}.answeredAt`, 'Answered question requires an answer timestamp');
      }

      if (hasSkippedAt) {
        addIssue(`${path}.skippedAt`, 'Answered question cannot have a skip timestamp');
      }

      break;
    }

    case 'skipped': {
      if (!hasSkippedAt) {
        addIssue(`${path}.skippedAt`, 'Skipped question requires a skip timestamp');
      }

      if (hasAnswer || hasEvaluation || hasEvaluationMetadata || hasAnsweredAt) {
        addIssue(`${path}.status`, 'Skipped question cannot contain answer data');
      }

      break;
    }
  }

  if (question.answeredAt && question.answeredAt.getTime() < question.generatedAt.getTime()) {
    addIssue(`${path}.answeredAt`, 'Answer timestamp cannot precede question generation');
  }

  if (question.skippedAt && question.skippedAt.getTime() < question.generatedAt.getTime()) {
    addIssue(`${path}.skippedAt`, 'Skip timestamp cannot precede question generation');
  }
}

// Expected performance derived from stored questions

function calculateExpectedPerformance(questions: readonly InterviewQuestionDocument[]): {
  answeredQuestions: number;
  skippedQuestions: number;
  earnedScore: number;
  maximumScore: number;
  overallScore: number;
  topicPerformance: Map<string, InterviewTopicPerformance>;
} {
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
    answeredQuestions,
    skippedQuestions,
    earnedScore,
    maximumScore,
    overallScore: calculatePercentage(earnedScore, maximumScore),
    topicPerformance,
  };
}

// Report integrity

function validateReportIntegrity(
  report: InterviewReportDocument,
  questions: readonly InterviewQuestionDocument[],
  addIssue: AddIssue,
): void {
  const expected = calculateExpectedPerformance(questions);

  if (report.totalQuestions !== questions.length) {
    addIssue('report.totalQuestions', 'Report question count does not match session');
  }

  if (report.answeredQuestions !== expected.answeredQuestions) {
    addIssue('report.answeredQuestions', 'Report answered count does not match session');
  }

  if (report.skippedQuestions !== expected.skippedQuestions) {
    addIssue('report.skippedQuestions', 'Report skipped count does not match session');
  }

  if (report.earnedScore !== expected.earnedScore) {
    addIssue('report.earnedScore', 'Report earned score does not match evaluations');
  }

  if (report.maximumScore !== expected.maximumScore) {
    addIssue('report.maximumScore', 'Report maximum score does not match questions');
  }

  if (!percentagesMatch(report.overallScore, expected.overallScore)) {
    addIssue('report.overallScore', 'Report overall score is inconsistent');
  }

  if (report.topicPerformance.length !== expected.topicPerformance.size) {
    addIssue('report.topicPerformance', 'Report topic count does not match session');
  }

  const seenTopics = new Set<string>();

  for (const [index, topic] of report.topicPerformance.entries()) {
    const path = `report.topicPerformance.${String(index)}`;

    if (seenTopics.has(topic.topic)) {
      addIssue(`${path}.topic`, 'Duplicate performance topic');

      continue;
    }

    seenTopics.add(topic.topic);

    const expectedTopic = expected.topicPerformance.get(topic.topic);

    if (!expectedTopic) {
      addIssue(`${path}.topic`, 'Performance topic does not exist in session');

      continue;
    }

    if (
      topic.totalQuestions !== expectedTopic.totalQuestions ||
      topic.answeredQuestions !== expectedTopic.answeredQuestions ||
      topic.skippedQuestions !== expectedTopic.skippedQuestions ||
      topic.earnedScore !== expectedTopic.earnedScore ||
      topic.maximumScore !== expectedTopic.maximumScore ||
      !percentagesMatch(topic.percentage, expectedTopic.percentage)
    ) {
      addIssue(path, 'Topic performance does not match evaluations');
    }
  }
}

// Session integrity

export function validateInterviewIntegrity(session: IntegritySession): InterviewIntegrityIssue[] {
  const issues: InterviewIntegrityIssue[] = [];

  const addIssue: AddIssue = (path, message) => {
    issues.push({ path, message });
  };

  const { questions, config } = session;

  if (
    questions.length < INTERVIEW_LIMITS.MIN_QUESTIONS ||
    questions.length > INTERVIEW_LIMITS.MAX_QUESTIONS ||
    questions.length > config.totalQuestions
  ) {
    addIssue('questions', 'Generated question count exceeds allowed limits');
  }

  if (session.currentQuestionIndex !== questions.length - 1) {
    addIssue(
      'currentQuestionIndex',
      'Current question index must reference the last generated question',
    );
  }

  let pendingQuestions = 0;

  for (const [index, question] of questions.entries()) {
    validateQuestionIntegrity(question, index, addIssue);

    const path = `questions.${String(index)}`;

    if (question.difficulty !== config.difficulty) {
      addIssue(`${path}.difficulty`, 'Question difficulty must match interview configuration');
    }

    if (question.status === 'pending') {
      pendingQuestions += 1;

      if (index !== questions.length - 1) {
        addIssue(`${path}.status`, 'Only the last generated question may be pending');
      }
    }

    if (question.generatedAt.getTime() < session.startedAt.getTime()) {
      addIssue(`${path}.generatedAt`, 'Question generation cannot precede session start');
    }

    if (session.completedAt) {
      const completedAt = session.completedAt.getTime();

      if (
        question.generatedAt.getTime() > completedAt ||
        (question.answeredAt && question.answeredAt.getTime() > completedAt) ||
        (question.skippedAt && question.skippedAt.getTime() > completedAt)
      ) {
        addIssue(path, 'Question timestamps cannot exceed session completion');
      }
    }
  }

  if (pendingQuestions > 1) {
    addIssue('questions', 'Session cannot contain multiple pending questions');
  }

  if (session.status === 'completed') {
    if (questions.length !== config.totalQuestions) {
      addIssue('questions', 'Completed session requires all configured questions');
    }

    if (pendingQuestions !== 0) {
      addIssue('questions', 'Completed session cannot contain pending questions');
    }

    if (!session.completedAt) {
      addIssue('completedAt', 'Completed session requires a completion timestamp');
    }
  } else {
    if (isPresent(session.completedAt)) {
      addIssue('completedAt', 'Only completed sessions may have a completion timestamp');
    }
  }

  if (session.completedAt && session.completedAt.getTime() < session.startedAt.getTime()) {
    addIssue('completedAt', 'Completion cannot precede session start');
  }

  if (session.report) {
    if (session.status !== 'completed') {
      addIssue('report', 'Report is allowed only for completed sessions');
    }

    validateReportIntegrity(session.report, questions, addIssue);

    if (
      session.completedAt &&
      session.report.generatedAt.getTime() < session.completedAt.getTime()
    ) {
      addIssue('report.generatedAt', 'Report generation cannot precede session completion');
    }
  }

  return issues;
}

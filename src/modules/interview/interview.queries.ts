// Inclusion-only projection for read-only list endpoints. Keep question statuses
// for progress and the score for report summaries, not answers or AI metadata.
export const INTERVIEW_SUMMARY_PROJECTION = {
  _id: 1,
  userId: 1,
  config: 1,
  status: 1,
  'questions.status': 1,
  'report.overallScore': 1,
  startedAt: 1,
  completedAt: 1,
  createdAt: 1,
  updatedAt: 1,
} as const;

export const INTERVIEW_HISTORY_SORT = { createdAt: -1, _id: -1 } as const;
export const INTERVIEW_ACTIVE_SORT = { updatedAt: -1, _id: -1 } as const;

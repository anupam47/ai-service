import type { Schema } from 'mongoose';

import type { InterviewSession } from './interview.types.js';

export function registerInterviewIndexes(schema: Schema<InterviewSession>): void {
  schema.index(
    {
      userId: 1,
      createdAt: -1,
    },
    {
      name: 'interview_user_history_idx',
    },
  );

  schema.index(
    {
      userId: 1,
      status: 1,
      updatedAt: -1,
    },
    {
      name: 'interview_user_status_updated_idx',
    },
  );
}

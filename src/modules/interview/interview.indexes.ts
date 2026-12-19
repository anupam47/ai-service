import type { Schema } from 'mongoose';

import type { InterviewSession } from './interview.types.js';

// New names allow these indexes to be built alongside existing production indexes.
// Legacy indexes are not dropped automatically; cleanup requires a reviewed migration.
export function registerInterviewIndexes(schema: Schema<InterviewSession>): void {
  schema.index(
    {
      userId: 1,
      createdAt: -1,
      _id: -1,
    },
    {
      name: 'interview_user_history_sort_idx',
    },
  );

  schema.index(
    {
      userId: 1,
      status: 1,
      createdAt: -1,
      _id: -1,
    },
    {
      name: 'interview_user_status_history_sort_idx',
    },
  );

  schema.index(
    {
      userId: 1,
      status: 1,
      updatedAt: -1,
      _id: -1,
    },
    {
      name: 'interview_user_status_updated_sort_idx',
    },
  );
}

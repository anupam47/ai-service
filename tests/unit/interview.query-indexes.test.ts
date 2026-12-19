import { describe, expect, it } from 'vitest';

import { interviewSessionSchema } from '../../src/modules/interview/interview.model.js';

describe('Interview query indexes', () => {
  it.each([
    {
      name: 'interview_user_history_sort_idx',
      keys: [
        ['userId', 1],
        ['createdAt', -1],
        ['_id', -1],
      ],
    },
    {
      name: 'interview_user_status_history_sort_idx',
      keys: [
        ['userId', 1],
        ['status', 1],
        ['createdAt', -1],
        ['_id', -1],
      ],
    },
    {
      name: 'interview_user_status_updated_sort_idx',
      keys: [
        ['userId', 1],
        ['status', 1],
        ['updatedAt', -1],
        ['_id', -1],
      ],
    },
  ])('registers its complete ordered key pattern: $name', ({ name, keys }) => {
    const index = interviewSessionSchema.indexes().find(([, options]) => options.name === name);

    if (!index) {
      throw new Error('Missing required interview index');
    }

    expect(Object.entries(index[0])).toEqual(keys);
  });

  it('does not declare the superseded legacy index names for new databases', () => {
    const names = interviewSessionSchema.indexes().map(([, options]) => options.name);

    expect(names).not.toContain('interview_user_history_idx');
    expect(names).not.toContain('interview_user_status_updated_idx');
  });
});

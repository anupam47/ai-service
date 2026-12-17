import { Error as MongooseError } from 'mongoose';

import type { Schema } from 'mongoose';

import { validateInterviewIntegrity } from './interview.integrity.js';

import type { InterviewSession } from './interview.types.js';

export function registerInterviewMiddleware(schema: Schema<InterviewSession>): void {
  schema.post('validate', function (document) {
    const issues = validateInterviewIntegrity(document);

    if (issues.length === 0) {
      return;
    }

    const error = new MongooseError.ValidationError();

    for (const issue of issues) {
      error.addError(
        issue.path,
        new MongooseError.ValidatorError({
          path: issue.path,
          message: issue.message,
        }),
      );
    }

    throw error;
  });
}

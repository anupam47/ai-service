import { AppError } from './app-error.js';

export interface ValidationIssue {
  path: string;
  code: string;
}

export class ValidationError extends AppError {
  constructor(public readonly issues: ValidationIssue[]) {
    super('VALIDATION_ERROR', 400, 'Request validation failed');
  }
}

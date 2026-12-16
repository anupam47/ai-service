import type { RequestHandler } from 'express';
import { AppError } from '../errors/app-error.js';

export function authorizeRoles(...allowedRoles: string[]): RequestHandler {
  return (request, _response, next): void => {
    if (!request.auth) {
      next(new AppError('AUTH_REQUIRED', 401, 'Authentication is required'));
      return;
    }

    if (!allowedRoles.includes(request.auth.role)) {
      next(new AppError('AUTH_ROLE_FORBIDDEN', 403, 'Insufficient role privileges'));
      return;
    }

    next();
  };
}

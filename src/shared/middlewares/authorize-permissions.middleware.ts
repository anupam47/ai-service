import type { RequestHandler } from 'express';
import { AppError } from '../errors/app-error.js';

export function authorizePermissions(...requiredPermissions: string[]): RequestHandler {
  return (request, _response, next): void => {
    if (!request.auth) {
      next(new AppError('AUTH_REQUIRED', 401, 'Authentication is required'));
      return;
    }

    const userPermissions = new Set(request.auth.permissions);

    const hasPermissions =
      requiredPermissions.length > 0 &&
      requiredPermissions.every((permission) => userPermissions.has(permission));

    if (!hasPermissions) {
      next(new AppError('AUTH_PERMISSION_FORBIDDEN', 403, 'Insufficient permissions'));
      return;
    }

    next();
  };
}

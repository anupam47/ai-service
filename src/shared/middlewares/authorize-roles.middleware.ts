import type { RequestHandler } from 'express';

export function authorizeRoles(...allowedRoles: string[]): RequestHandler {
  return (request, response, next): void => {
    if (!request.auth) {
      response.status(401).json({
        success: false,
        error: {
          code: 'AUTH_REQUIRED',
          message: 'Authentication is required',
        },
      });
      return;
    }

    if (!allowedRoles.includes(request.auth.role)) {
      response.status(403).json({
        success: false,
        error: {
          code: 'AUTH_ROLE_FORBIDDEN',
          message: 'Insufficient role privileges',
        },
      });
      return;
    }

    next();
  };
}

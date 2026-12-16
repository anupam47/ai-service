import type { RequestHandler } from 'express';

export function authorizePermissions(...requiredPermissions: string[]): RequestHandler {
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

    const userPermissions = new Set(request.auth.permissions);

    const hasPermissions =
      requiredPermissions.length > 0 &&
      requiredPermissions.every((permission) => userPermissions.has(permission));

    if (!hasPermissions) {
      response.status(403).json({
        success: false,
        error: {
          code: 'AUTH_PERMISSION_FORBIDDEN',
          message: 'Insufficient permissions',
        },
      });
      return;
    }

    next();
  };
}

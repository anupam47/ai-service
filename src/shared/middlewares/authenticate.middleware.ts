import type { Request, Response, NextFunction } from 'express';

import { validateAccessToken } from '../../integrations/auth/auth.client.js';
import { AuthClientError } from '../../integrations/auth/auth.types.js';

export async function authenticate(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const authorization = request.headers.authorization;

  response.setHeader('Cache-Control', 'no-store');

  if (!authorization) {
    response.status(401).json({
      success: false,
      error: {
        code: 'AUTH_TOKEN_MISSING',
        message: 'Authorization credentials are required',
      },
    });
    return;
  }

  const match = /^Bearer ([^\s,]+)$/iu.exec(authorization);
  const accessToken = match?.[1];

  if (!accessToken) {
    response.status(401).json({
      success: false,
      error: {
        code: 'AUTH_HEADER_INVALID',
        message: 'Invalid authorization header',
      },
    });
    return;
  }

  try {
    request.auth = await validateAccessToken(accessToken);
  } catch (error: unknown) {
    if (error instanceof AuthClientError) {
      response.status(error.statusCode).json({
        success: false,
        error: {
          code: error.code,
          message: error.message,
        },
      });
      return;
    }

    next(error);
    return;
  }

  next();
}

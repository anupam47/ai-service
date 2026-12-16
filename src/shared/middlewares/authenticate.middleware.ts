import type { Request, Response, NextFunction } from 'express';

import { validateAccessToken } from '../../integrations/auth/auth.client.js';
import { AppError } from '../errors/app-error.js';

export async function authenticate(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const authorization = request.headers.authorization;

  response.setHeader('Cache-Control', 'no-store');

  if (!authorization) {
    next(new AppError('AUTH_TOKEN_MISSING', 401, 'Authorization credentials are required'));
    return;
  }

  const match = /^Bearer ([^\s,]+)$/iu.exec(authorization);
  const accessToken = match?.[1];

  if (!accessToken) {
    next(new AppError('AUTH_HEADER_INVALID', 401, 'Invalid authorization header'));
    return;
  }

  try {
    request.auth = await validateAccessToken(accessToken);
  } catch (error: unknown) {
    next(error);
    return;
  }

  next();
}

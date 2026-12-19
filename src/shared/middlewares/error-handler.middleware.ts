import type { Request, Response, NextFunction } from 'express';

import { AppError } from '../errors/app-error.js';
import { ValidationError } from '../errors/validation-error.js';
import { getHttpErrorDetails } from '../logger/http-error-details.js';
import { logger } from '../logger/logger.js';

export function errorHandler(
  error: unknown,
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (response.headersSent) {
    logger.error(
      {
        event: 'http_application_error',
        requestId: request.id,
        code: 'HTTP_RESPONSE_ALREADY_STARTED',
        statusCode: response.statusCode,
        error: getHttpErrorDetails(error),
      },
      'HTTP response interrupted',
    );

    // Express must finish/abort the existing response. Do not forward an
    // arbitrary error message, cause or stack to its default error logger.
    next(new Error('HTTP response interrupted'));
    return;
  }

  if (error instanceof ValidationError) {
    response.status(error.statusCode).json({
      success: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.issues,
      },
    });
    return;
  }

  if (error instanceof AppError) {
    if (error.statusCode >= 500) {
      logger.error(
        {
          event: 'http_application_error',
          requestId: request.id,
          code: error.code,
          statusCode: error.statusCode,
        },
        'Application error',
      );
    }

    response.status(error.statusCode).json({
      success: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });
    return;
  }

  if (error instanceof Error && 'type' in error && error.type === 'entity.parse.failed') {
    response.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Request body contains invalid JSON',
      },
    });
    return;
  }

  if (error instanceof Error && 'type' in error && error.type === 'entity.too.large') {
    response.status(413).json({
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds the allowed size',
      },
    });
    return;
  }

  logger.error(
    {
      event: 'http_application_error',
      requestId: request.id,
      code: 'INTERNAL_SERVER_ERROR',
      statusCode: 500,
      error: getHttpErrorDetails(error),
    },
    'Unhandled application error',
  );

  response.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}

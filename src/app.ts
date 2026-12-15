import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { apiRouter } from './routes/index.js';
import { logger } from './shared/logger/logger.js';
import { safeErrorDetails } from './shared/errors/safe-error.js';

export const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (origin === undefined || origin === env.CLIENT_ORIGIN) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  }),
);
app.use(
  pinoHttp({
    logger,
  }),
);
app.use(express.json({ limit: '1mb' }));

app.use(apiRouter);

app.use((_request: Request, response: Response) => {
  response.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found',
    },
  });
});

// Express identifies error handlers by the four-argument signature.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((error: unknown, _request: Request, response: Response, _next: NextFunction): void => {
  if (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    error.type === 'entity.parse.failed'
  ) {
    response.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Request body contains invalid JSON',
      },
    });
    return;
  }
  logger.error({ error: safeErrorDetails(error) }, 'Unhandled application error');
  response.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    },
  });
});

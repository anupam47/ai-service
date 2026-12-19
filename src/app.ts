import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

import { env } from './config/env.js';
import { apiRouter } from './routes/index.js';
import { NotFoundError } from './shared/errors/app-error.js';
import { createHttpLogger, REQUEST_ID_HEADER } from './shared/logger/http-logger.js';
import { errorHandler } from './shared/middlewares/error-handler.middleware.js';

export const app = express();

app.disable('x-powered-by');

// Correlate every request, including preflight and parser errors.
app.use(createHttpLogger());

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
    exposedHeaders: [REQUEST_ID_HEADER],
  }),
);

app.use(express.json({ limit: '1mb' }));

app.use(apiRouter);

app.use((_request, _response, next) => {
  next(new NotFoundError('Route not found'));
});

app.use(errorHandler);

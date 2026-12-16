import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';

import { env } from './config/env.js';
import { apiRouter } from './routes/index.js';
import { logger } from './shared/logger/logger.js';
import { NotFoundError } from './shared/errors/app-error.js';
import { errorHandler } from './shared/middlewares/error-handler.middleware.js';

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

app.use(pinoHttp({ logger }));

app.use(express.json({ limit: '1mb' }));

app.use(apiRouter);

app.use((_request, _response, next) => {
  next(new NotFoundError('Route not found'));
});

app.use(errorHandler);

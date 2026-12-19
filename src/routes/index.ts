import { Router } from 'express';

import { healthRouter } from './health.routes.js';
import { versionRouter } from './version.routes.js';
import { readinessRouter } from './readiness.routes.js';
import { authRouter } from './auth.routes.js';
import { metricsRouter } from './metrics.routes.js';

import { interviewRouter } from '../modules/interview/interview.routes.js';

export const apiRouter = Router();

apiRouter.use(healthRouter);
apiRouter.use(versionRouter);
apiRouter.use(readinessRouter);
apiRouter.use(authRouter);
apiRouter.use(metricsRouter);

apiRouter.use('/api/v1/interviews', interviewRouter);

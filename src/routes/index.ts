import { Router } from 'express';
import { healthRouter } from './health.routes.js';
import { versionRouter } from './version.routes.js';
import { readinessRouter } from './readiness.routes.js';
import { authRouter } from './auth.routes.js';

export const apiRouter = Router();

apiRouter.use(healthRouter);
apiRouter.use(versionRouter);
apiRouter.use(readinessRouter);
apiRouter.use(authRouter);

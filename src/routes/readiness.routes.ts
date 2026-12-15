import { Router, type Request, type Response } from 'express';
import { checkDatabaseReadiness, getDatabaseState } from '../config/database.js';
import { env } from '../config/env.js';
import { isAcceptingTraffic } from '../shared/runtime-state.js';

export const readinessRouter = Router();

readinessRouter.get('/ready', async (_request: Request, response: Response) => {
  const state = getDatabaseState();
  const pingSucceeded =
    isAcceptingTraffic() && state === 'connected' ? await checkDatabaseReadiness() : false;
  const reachable = pingSucceeded && isAcceptingTraffic() && getDatabaseState() === 'connected';

  if (reachable) {
    response.status(200).json({
      success: true,
      service: env.SERVICE_NAME,
      status: 'ready',
      dependencies: {
        mongodb: 'connected',
      },
    });
    return;
  }

  response.status(503).json({
    success: false,
    service: env.SERVICE_NAME,
    status: 'not_ready',
    dependencies: {
      mongodb: 'disconnected',
    },
  });
});

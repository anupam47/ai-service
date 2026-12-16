import { Router } from 'express';

import { authenticate } from '../shared/middlewares/authenticate.middleware.js';
import { authorizeRoles } from '../shared/middlewares/authorize-roles.middleware.js';
import { generalApiRateLimiter } from '../shared/middlewares/rate-limit.middleware.js';

export const authRouter = Router();

authRouter.get(
  '/api/v1/auth/me',
  authenticate,
  authorizeRoles('user', 'admin', 'superadmin', 'owner'),
  generalApiRateLimiter,
  (request, response) => {
    response.status(200).json({
      success: true,
      data: request.auth,
    });
  },
);

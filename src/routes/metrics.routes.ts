import { Router } from 'express';

import { env } from '../config/env.js';
import { getDatabaseState, isDatabaseReadinessProbeInFlight } from '../config/database.js';
import { geminiHealth, mongoHealth, taansHealth } from '../shared/health/dependency-health.js';
import { isAcceptingTraffic } from '../shared/runtime-state.js';

import { authAdmission } from '../integrations/auth/auth-admission.js';
import { llmMetrics } from '../integrations/llm/llm.observability.js';
import { getGeminiQuotaSnapshot } from '../integrations/llm/providers/gemini-quota.service.js';
import { httpMetrics } from '../shared/metrics/http-metrics.js';
import { runtimeMetrics } from '../shared/metrics/runtime-metrics.js';
import { authenticate } from '../shared/middlewares/authenticate.middleware.js';
import { authorizeRoles } from '../shared/middlewares/authorize-roles.middleware.js';
import { generalApiRateLimiter } from '../shared/middlewares/rate-limit.middleware.js';

export const metricsRouter = Router();

metricsRouter.get(
  '/api/v1/metrics',
  authenticate,
  authorizeRoles('admin', 'superadmin', 'owner'),
  generalApiRateLimiter,
  async (_request, response) => {
    const quota = await getGeminiQuotaSnapshot();

    const databaseState = getDatabaseState();
    const databaseHealth = mongoHealth.snapshot();
    const gemini = geminiHealth.snapshot();
    const geminiConfigured = Boolean(env.GEMINI_API_KEY);

    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json({
      success: true,
      data: {
        ...httpMetrics.snapshot(),
        runtime: runtimeMetrics.snapshot(),
        dependencies: {
          acceptingTraffic: isAcceptingTraffic(),
          mongodb: {
            ...databaseHealth,
            connectionState: databaseState,
            probeInFlight: isDatabaseReadinessProbeInFlight(),
            status: databaseState === 'connected' ? databaseHealth.status : 'unavailable',
          },
          taans: {
            ...taansHealth.snapshot(),
            admission: authAdmission.snapshot(),
          },
          gemini: {
            ...gemini,
            configured: geminiConfigured,
            status: geminiConfigured ? gemini.status : 'not_configured',
          },
        },
        llm: {
          ...llmMetrics.snapshot(),
          quota,
        },
      },
    });
  },
);

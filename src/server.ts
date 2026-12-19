import type { Server } from 'node:http';
import { app } from './app.js';
import { env } from './config/env.js';
import { logger } from './shared/logger/logger.js';
import { closeDatabase, connectDatabase } from './config/database.js';
import { markAcceptingTraffic, markNotAcceptingTraffic } from './shared/runtime-state.js';
import { safeErrorDetails } from './shared/errors/safe-error.js';
import { runtimeMetrics } from './shared/metrics/runtime-metrics.js';
import { drainServerAndCloseDatabase } from './shared/shutdown.js';

let server: Server | null = null;
let shutdownStarted = false;
let shutdownExitCode = 0;

const shutdown = (reason: NodeJS.Signals | 'startup_failure', failed = false): void => {
  if (failed) {
    shutdownExitCode = 1;
  }

  if (shutdownStarted) {
    logger.warn({ reason }, 'Repeated shutdown request ignored');
    return;
  }

  shutdownStarted = true;
  markNotAcceptingTraffic();
  runtimeMetrics.stop();
  logger.info({ reason }, 'Shutdown started');

  const forceShutdownTimeout = setTimeout(() => {
    logger.error('Shutdown deadline exceeded; forcing process exit');
    try {
      server?.closeAllConnections();
    } finally {
      process.exit(1);
    }
  }, 15000);

  void drainServerAndCloseDatabase(server, closeDatabase, {
    onError: (stage, error): void => {
      logger.error(
        { error: safeErrorDetails(error) },
        stage === 'http' ? 'HTTP server shutdown failed' : 'MongoDB shutdown failed',
      );
    },
    onForcedConnectionsClose: (): void => {
      logger.warn('Shutdown timeout reached; closing idle and active HTTP connections');
    },
  })
    .then((clean) => {
      clearTimeout(forceShutdownTimeout);
      process.exit(clean ? shutdownExitCode : 1);
    })
    .catch((error: unknown) => {
      clearTimeout(forceShutdownTimeout);
      logger.error({ error: safeErrorDetails(error) }, 'Shutdown failed unexpectedly');
      process.exit(1);
    });
};

async function bootstrap(): Promise<void> {
  try {
    if (env.MONGODB_URI) {
      await connectDatabase();
    } else if (env.NODE_ENV === 'production') {
      throw new Error('MongoDB configuration is missing');
    } else {
      logger.warn('Starting without MongoDB; readiness will report not ready');
    }

    if (shutdownStarted) {
      return;
    }

    server = app.listen(env.PORT, '0.0.0.0', () => {
      if (shutdownStarted) {
        return;
      }

      runtimeMetrics.start();
      markAcceptingTraffic();

      logger.info(
        {
          service: env.SERVICE_NAME,
          port: env.PORT,
          environment: env.NODE_ENV,
        },
        'AI service started',
      );
    });

    server.on('error', (error: Error) => {
      logger.fatal({ error: safeErrorDetails(error) }, 'Server failed to start');
      shutdown('startup_failure', true);
    });
  } catch (error: unknown) {
    if (shutdownStarted) {
      return;
    }

    logger.fatal({ error: safeErrorDetails(error) }, 'Application bootstrap failed');
    shutdown('startup_failure', true);
  }
}

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});

void bootstrap();

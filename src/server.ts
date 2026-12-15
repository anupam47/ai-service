import type { Server } from 'node:http';
import { app } from './app.js';
import { env } from './config/env.js';
import { logger } from './shared/logger/logger.js';
import { closeDatabase, connectDatabase } from './config/database.js';
import { markAcceptingTraffic, markNotAcceptingTraffic } from './shared/runtime-state.js';
import { safeErrorDetails } from './shared/errors/safe-error.js';

let server: Server | null = null;
let shutdownStarted = false;
let forceShutdownTimeout: ReturnType<typeof setTimeout> | null = null;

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

    markAcceptingTraffic();
    server = app.listen(env.PORT, '0.0.0.0', () => {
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
      process.exitCode = 1;
    });
  } catch (error: unknown) {
    logger.fatal({ error: safeErrorDetails(error) }, 'Application bootstrap failed');
    process.exit(1);
  }
}

const shutdown = (signal: NodeJS.Signals): void => {
  if (shutdownStarted) {
    logger.warn({ signal }, 'Repeated shutdown signal ignored');
    return;
  }
  shutdownStarted = true;
  markNotAcceptingTraffic();
  logger.info({ signal }, 'Shutdown signal received');

  forceShutdownTimeout = setTimeout(() => {
    logger.error('Shutdown deadline exceeded; forcing process exit');
    server?.closeAllConnections();
    process.exit(1);
  }, 15000);

  if (!server) {
    void closeDatabase()
      .catch((error: unknown) => {
        logger.error({ error: safeErrorDetails(error) }, 'MongoDB shutdown failed');
      })
      .finally(() => {
        if (forceShutdownTimeout) {
          clearTimeout(forceShutdownTimeout);
          forceShutdownTimeout = null;
        }
        process.exit(0);
      });
    return;
  }

  const shutdownTimeout = setTimeout(() => {
    logger.warn('Shutdown timeout reached; closing idle and active HTTP connections');
    server?.closeAllConnections();
  }, 10000);

  server.close((error) => {
    clearTimeout(shutdownTimeout);
    if (error) {
      logger.error({ error: safeErrorDetails(error) }, 'HTTP server shutdown failed');
    }
    void closeDatabase()
      .catch((databaseError: unknown) => {
        logger.error({ error: safeErrorDetails(databaseError) }, 'MongoDB shutdown failed');
      })
      .finally(() => {
        if (forceShutdownTimeout) {
          clearTimeout(forceShutdownTimeout);
          forceShutdownTimeout = null;
        }
        process.exit(error ? 1 : 0);
      });
  });
};

process.once('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.once('SIGINT', () => {
  shutdown('SIGINT');
});

void bootstrap();

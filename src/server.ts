import type { Server } from 'node:http';
import { app } from './app.js';
import { env } from './config/env.js';
import { logger } from './shared/logger/logger.js';

const server: Server = app.listen(env.PORT, '0.0.0.0', () => {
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
  logger.fatal({ err: error }, 'Server failed to start');
  process.exitCode = 1;
});

const shutdown = (signal: NodeJS.Signals): void => {
  logger.info({ signal }, 'Shutdown signal received');
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'Error during server shutdown');
      process.exit(1);
    }
    process.exit(0);
  });
};

process.once('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.once('SIGINT', () => {
  shutdown('SIGINT');
});

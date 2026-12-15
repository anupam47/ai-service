import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    hookTimeout: 120000,
    testTimeout: 30000,
    env: {
      NODE_ENV: 'test',
      PORT: '5001',
      SERVICE_NAME: 'ai-service',
      CLIENT_ORIGIN: 'http://localhost:8379',
      LOG_LEVEL: 'silent',
      MONGODB_URI: 'mongodb://127.0.0.1:27017',
      MONGODB_DB_NAME: 'ai_service_db_test',
      MONGODB_MAX_POOL_SIZE: '10',
      MONGODB_MIN_POOL_SIZE: '0',
      MONGODB_SERVER_SELECTION_TIMEOUT_MS: '10000',
    },
  },
});

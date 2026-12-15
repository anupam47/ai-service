import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      PORT: '5001',
      SERVICE_NAME: 'ai-service',
      CLIENT_ORIGIN: 'http://localhost:8379',
      LOG_LEVEL: 'silent',
    },
  },
});

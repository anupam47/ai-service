import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../shared/logger/logger.js';
import { safeErrorDetails } from '../shared/errors/safe-error.js';

let connectPromise: Promise<typeof mongoose> | null = null;
let listenersRegistered = false;

function registerConnectionListeners(): void {
  if (listenersRegistered) {
    return;
  }
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connected');
  });
  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });
  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB reconnected');
  });
  mongoose.connection.on('error', (error: Error) => {
    logger.error({ error: safeErrorDetails(error) }, 'MongoDB connection error');
  });
  mongoose.connection.on('close', () => {
    logger.info('MongoDB connection closed');
  });
}

export function getDatabaseState(): 'disconnected' | 'connected' | 'connecting' | 'disconnecting' {
  switch (mongoose.connection.readyState) {
    case mongoose.STATES.connected:
      return 'connected';
    case mongoose.STATES.connecting:
      return 'connecting';
    case mongoose.STATES.disconnecting:
      return 'disconnecting';
    default:
      return 'disconnected';
  }
}

export async function connectDatabase(uriOverride?: string): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === mongoose.STATES.connected) {
    return mongoose;
  }
  if (connectPromise) {
    return connectPromise;
  }
  if (env.NODE_ENV === 'production' && !env.MONGODB_URI) {
    throw new Error('MongoDB configuration is missing');
  }

  registerConnectionListeners();

  const uri = uriOverride ?? env.MONGODB_URI;
  if (!uri) {
    throw new Error('MongoDB URI is required');
  }

  connectPromise = mongoose
    .connect(uri, {
      dbName: env.MONGODB_DB_NAME,
      maxPoolSize: env.MONGODB_MAX_POOL_SIZE,
      minPoolSize: env.MONGODB_MIN_POOL_SIZE,
      serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    })
    .catch((error: unknown) => {
      connectPromise = null;
      throw error;
    });

  return connectPromise;
}

export async function checkDatabaseReadiness(timeoutMs = 1500): Promise<boolean> {
  if (mongoose.connection.readyState !== mongoose.STATES.connected || !mongoose.connection.db) {
    return false;
  }

  try {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        mongoose.connection.db.admin().ping(),
        new Promise<never>((_resolve, reject) => {
          timeout = setTimeout(() => {
            reject(new Error('Database readiness timeout'));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function closeDatabase(): Promise<void> {
  connectPromise = null;
  if (mongoose.connection.readyState !== mongoose.STATES.disconnected) {
    await mongoose.disconnect();
  }
}

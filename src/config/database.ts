import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../shared/logger/logger.js';
import { safeErrorDetails } from '../shared/errors/safe-error.js';
import { mongoHealth } from '../shared/health/dependency-health.js';
import { ReadinessProbe } from '../shared/health/readiness-probe.js';

let connectPromise: Promise<typeof mongoose> | null = null;
let listenersRegistered = false;
const readinessProbe = new ReadinessProbe(mongoHealth);

function registerConnectionListeners(): void {
  if (listenersRegistered) {
    return;
  }
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    readinessProbe.invalidate();
    logger.info('MongoDB connected');
  });
  mongoose.connection.on('disconnected', () => {
    readinessProbe.invalidate();
    logger.warn('MongoDB disconnected');
  });
  mongoose.connection.on('reconnected', () => {
    readinessProbe.invalidate();
    logger.info('MongoDB reconnected');
  });
  mongoose.connection.on('error', (error: Error) => {
    logger.error({ error: safeErrorDetails(error) }, 'MongoDB connection error');
  });
  mongoose.connection.on('close', () => {
    readinessProbe.invalidate();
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

  const pending = mongoose.connect(uri, {
    dbName: env.MONGODB_DB_NAME,
    maxPoolSize: env.MONGODB_MAX_POOL_SIZE,
    minPoolSize: env.MONGODB_MIN_POOL_SIZE,
    serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
  });

  connectPromise = pending;

  try {
    return await pending;
  } finally {
    if (connectPromise === pending) {
      connectPromise = null;
    }
  }
}

export async function checkDatabaseReadiness(timeoutMs = 1500): Promise<boolean> {
  const db = mongoose.connection.db;

  if (mongoose.connection.readyState !== mongoose.STATES.connected || !db) {
    return false;
  }

  const ready = await readinessProbe.check(() => db.admin().ping(), timeoutMs);

  return ready && getDatabaseState() === 'connected' && mongoose.connection.db === db;
}

export function isDatabaseReadinessProbeInFlight(): boolean {
  return readinessProbe.isInFlight();
}

export async function closeDatabase(): Promise<void> {
  readinessProbe.invalidate();
  connectPromise = null;
  // A transient disconnected state can still have a live driver attempting reconnect.
  await mongoose.disconnect();
}

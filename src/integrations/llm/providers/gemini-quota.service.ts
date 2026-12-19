import { env } from '../../../config/env.js';
import { AppError } from '../../../shared/errors/app-error.js';
import mongoose from 'mongoose';
import { GeminiQuotaModel } from './gemini-quota.model.js';

interface QuotaReservation {
  id: string;
  requestLimit: number;
  tokenLimit: number;
  tokens: number;
  expiresAt: Date;
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

const pacificDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

interface QuotaWindow {
  minuteWindow: number;
  pacificDate: string;
  minuteId: string;
  dayId: string;
}

function getQuotaWindow(now: number): QuotaWindow {
  const minuteWindow = Math.floor(now / MINUTE_MS);
  const pacificDate = pacificDateFormatter.format(new Date(now));

  return {
    minuteWindow,
    pacificDate,
    minuteId: `gemini:minute:${String(minuteWindow)}`,
    dayId: `gemini:day:${pacificDate}`,
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

function quotaExceeded(): AppError {
  return new AppError(
    'GEMINI_LOCAL_QUOTA_EXCEEDED',
    429,
    'AI usage limit reached. Please try again later.',
  );
}

async function reserveQuota(reservation: QuotaReservation): Promise<void> {
  if (reservation.tokens > reservation.tokenLimit) {
    throw quotaExceeded();
  }

  try {
    await GeminiQuotaModel.updateOne(
      { _id: reservation.id },
      {
        $setOnInsert: {
          requests: 0,
          tokens: 0,
          expiresAt: reservation.expiresAt,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    if (!isDuplicateKeyError(error)) {
      throw error;
    }
  }

  const result = await GeminiQuotaModel.updateOne(
    {
      _id: reservation.id,
      requests: {
        $lt: reservation.requestLimit,
      },
      tokens: {
        $lte: reservation.tokenLimit - reservation.tokens,
      },
    },
    {
      $inc: {
        requests: 1,
        tokens: reservation.tokens,
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw quotaExceeded();
  }
}

export function estimateInputTokens(prompt: string, systemInstruction?: string): number {
  const inputBytes =
    Buffer.byteLength(prompt, 'utf8') + Buffer.byteLength(systemInstruction ?? '', 'utf8');

  return Math.max(1, inputBytes + 256);
}

export async function reserveGeminiQuota(estimatedTokens: number): Promise<void> {
  if (!Number.isSafeInteger(estimatedTokens) || estimatedTokens <= 0) {
    throw new AppError('GEMINI_INVALID_TOKEN_ESTIMATE', 400, 'Invalid AI input token estimate');
  }

  const now = Date.now();

  const { minuteWindow, minuteId, dayId } = getQuotaWindow(now);

  try {
    await reserveQuota({
      id: minuteId,
      requestLimit: env.GEMINI_RPM_LIMIT,
      tokenLimit: env.GEMINI_TPM_LIMIT,
      tokens: estimatedTokens,
      expiresAt: new Date((minuteWindow + 2) * MINUTE_MS),
    });

    await reserveQuota({
      id: dayId,
      requestLimit: env.GEMINI_RPD_LIMIT,
      tokenLimit: Number.MAX_SAFE_INTEGER,
      tokens: estimatedTokens,
      expiresAt: new Date(now + 3 * DAY_MS),
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError(
      'GEMINI_QUOTA_SERVICE_UNAVAILABLE',
      503,
      'AI service is temporarily unavailable',
    );
  }
}

interface QuotaMetric {
  used: number;
  limit: number;
  remaining: number;
  utilizationPercent: number;
}

export type GeminiQuotaSnapshot =
  | {
      status: 'available';
      minute: {
        startedAt: string;
        resetsAt: string;
        rpm: QuotaMetric;
        estimatedTpm: QuotaMetric;
      };
      day: {
        date: string;
        timezone: 'America/Los_Angeles';
        rpd: QuotaMetric;
      };
    }
  | { status: 'unavailable' };

function quotaMetric(used: number, limit: number): QuotaMetric {
  if (!Number.isSafeInteger(used) || used < 0) {
    throw new Error('Invalid Gemini quota counter');
  }

  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    utilizationPercent: Math.round((used / limit) * 10000) / 100,
  };
}

// Read only the two current quota windows. Never mutate counters or
// reserve tokens for a monitoring request. Report unavailable rather
// than pretending quota is unused when MongoDB cannot be queried.
export async function getGeminiQuotaSnapshot(): Promise<GeminiQuotaSnapshot> {
  try {
    if (GeminiQuotaModel.db.readyState !== mongoose.STATES.connected) {
      return { status: 'unavailable' };
    }

    const { minuteWindow, pacificDate, minuteId, dayId } = getQuotaWindow(Date.now());

    const records = await GeminiQuotaModel.find({
      _id: { $in: [minuteId, dayId] },
    })
      .select({ _id: 1, requests: 1, tokens: 1 })
      .maxTimeMS(1000)
      .lean()
      .exec();

    const minute = records.find((record) => record._id === minuteId);
    const day = records.find((record) => record._id === dayId);

    return {
      status: 'available',
      minute: {
        startedAt: new Date(minuteWindow * MINUTE_MS).toISOString(),
        resetsAt: new Date((minuteWindow + 1) * MINUTE_MS).toISOString(),
        rpm: quotaMetric(minute ? minute.requests : 0, env.GEMINI_RPM_LIMIT),
        estimatedTpm: quotaMetric(minute ? minute.tokens : 0, env.GEMINI_TPM_LIMIT),
      },
      day: {
        date: pacificDate,
        timezone: 'America/Los_Angeles',
        rpd: quotaMetric(day ? day.requests : 0, env.GEMINI_RPD_LIMIT),
      },
    };
  } catch {
    return { status: 'unavailable' };
  }
}

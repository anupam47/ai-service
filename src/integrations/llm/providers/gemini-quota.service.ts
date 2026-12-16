import { env } from '../../../config/env.js';
import { AppError } from '../../../shared/errors/app-error.js';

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

  const minuteWindow = Math.floor(now / MINUTE_MS);

  const pacificDate = pacificDateFormatter.format(new Date(now));

  try {
    await reserveQuota({
      id: `gemini:minute:${String(minuteWindow)}`,
      requestLimit: env.GEMINI_RPM_LIMIT,
      tokenLimit: env.GEMINI_TPM_LIMIT,
      tokens: estimatedTokens,
      expiresAt: new Date((minuteWindow + 2) * MINUTE_MS),
    });

    await reserveQuota({
      id: `gemini:day:${pacificDate}`,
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

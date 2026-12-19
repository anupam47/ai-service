import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';

import type { LLMTokenUsage } from './llm.types.js';

export type LLMOperation =
  | 'question_generation'
  | 'adaptive_question_generation'
  | 'answer_evaluation'
  | 'report_generation'
  | 'other';
export type LLMGenerationMode = 'text' | 'structured';
export type LLMGenerationStage =
  'client_initialization' | 'quota_reservation' | 'provider_request' | 'response_validation';

const operationContext = new AsyncLocalStorage<LLMOperation>();

export function withLLMOperation<TResult>(
  operation: LLMOperation,
  execute: () => TResult,
): TResult {
  return operationContext.run(operation, execute);
}

export function getLLMOperation(): LLMOperation {
  return operationContext.getStore() ?? 'other';
}

interface Timing {
  count: number;
  sumMs: number;
  maxMs: number;
}

interface TokenField {
  tokens: number;
  observations: number;
}

interface Aggregate {
  generationAttempts: number;
  generationSucceeded: number;
  generationFailed: number;
  textAttempts: number;
  structuredAttempts: number;
  quotaReservations: number;
  reservedEstimatedInputTokens: number;
  localQuotaRejections: number;
  quotaServiceFailures: number;
  providerRequests: number;
  providerResponses: number;
  providerFailures: number;
  providerRateLimits: number;
  providerTimeouts: number;
  structuredValidationSucceeded: number;
  structuredValidationFailed: number;
  failuresByStage: Record<LLMGenerationStage, number>;
  generationLatency: Timing;
  providerLatency: Timing;
  tokenUsage: { input: TokenField; output: TokenField; total: TokenField };
  responsesWithIncompleteUsage: number;
}

interface TimingSnapshot {
  observations: number;
  averageMs: number | null;
  maxMs: number | null;
}

export interface LLMOperationMetricsSnapshot {
  generationAttempts: number;
  generationSucceeded: number;
  generationFailed: number;
  activeGenerations: number;
  textAttempts: number;
  structuredAttempts: number;
  quotaReservations: number;
  reservedEstimatedInputTokens: number;
  localQuotaRejections: number;
  quotaServiceFailures: number;
  providerRequests: number;
  providerResponses: number;
  providerFailures: number;
  providerRateLimits: number;
  providerTimeouts: number;
  structuredValidationSucceeded: number;
  structuredValidationFailed: number;
  failuresByStage: Record<LLMGenerationStage, number>;
  generationLatency: TimingSnapshot;
  providerLatency: TimingSnapshot;
  tokenUsage: {
    input: TokenField;
    output: TokenField;
    total: TokenField;
    responsesWithIncompleteUsage: number;
  };
}

export interface LLMMetricsSnapshot {
  scope: 'process';
  total: LLMOperationMetricsSnapshot;
  operations: Record<LLMOperation, LLMOperationMetricsSnapshot>;
}

interface GenerationTracker {
  quotaReserved(estimatedTokens: number): void;
  providerStarted(): void;
  providerResponded(usage: LLMTokenUsage): void;
  succeed(): void;
  fail(stage: LLMGenerationStage, errorCode: string): void;
}

function createTiming(): Timing {
  return { count: 0, sumMs: 0, maxMs: 0 };
}

function createTokenField(): TokenField {
  return { tokens: 0, observations: 0 };
}

function createAggregate(): Aggregate {
  return {
    generationAttempts: 0,
    generationSucceeded: 0,
    generationFailed: 0,
    textAttempts: 0,
    structuredAttempts: 0,
    quotaReservations: 0,
    reservedEstimatedInputTokens: 0,
    localQuotaRejections: 0,
    quotaServiceFailures: 0,
    providerRequests: 0,
    providerResponses: 0,
    providerFailures: 0,
    providerRateLimits: 0,
    providerTimeouts: 0,
    structuredValidationSucceeded: 0,
    structuredValidationFailed: 0,
    failuresByStage: {
      client_initialization: 0,
      quota_reservation: 0,
      provider_request: 0,
      response_validation: 0,
    },
    generationLatency: createTiming(),
    providerLatency: createTiming(),
    tokenUsage: {
      input: createTokenField(),
      output: createTokenField(),
      total: createTokenField(),
    },
    responsesWithIncompleteUsage: 0,
  };
}

function addTiming(timing: Timing, durationMs: number): void {
  const duration = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;

  timing.count += 1;
  timing.sumMs += duration;
  timing.maxMs = Math.max(timing.maxMs, duration);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function getTiming(timing: Timing): TimingSnapshot {
  return {
    observations: timing.count,
    averageMs: timing.count === 0 ? null : round(timing.sumMs / timing.count),
    maxMs: timing.count === 0 ? null : round(timing.maxMs),
  };
}

function addTokens(field: TokenField, value: number | null): boolean {
  if (value === null || !Number.isSafeInteger(value) || value < 0) {
    return false;
  }

  field.tokens += value;
  field.observations += 1;

  return true;
}

function recordUsage(aggregate: Aggregate, usage: LLMTokenUsage): void {
  const inputKnown = addTokens(aggregate.tokenUsage.input, usage.inputTokens);
  const outputKnown = addTokens(aggregate.tokenUsage.output, usage.outputTokens);
  const totalKnown = addTokens(aggregate.tokenUsage.total, usage.totalTokens);

  if (!inputKnown || !outputKnown || !totalKnown) {
    aggregate.responsesWithIncompleteUsage += 1;
  }
}

function snapshotAggregate(aggregate: Aggregate): LLMOperationMetricsSnapshot {
  return {
    generationAttempts: aggregate.generationAttempts,
    generationSucceeded: aggregate.generationSucceeded,
    generationFailed: aggregate.generationFailed,
    activeGenerations:
      aggregate.generationAttempts - aggregate.generationSucceeded - aggregate.generationFailed,
    textAttempts: aggregate.textAttempts,
    structuredAttempts: aggregate.structuredAttempts,
    quotaReservations: aggregate.quotaReservations,
    reservedEstimatedInputTokens: aggregate.reservedEstimatedInputTokens,
    localQuotaRejections: aggregate.localQuotaRejections,
    quotaServiceFailures: aggregate.quotaServiceFailures,
    providerRequests: aggregate.providerRequests,
    providerResponses: aggregate.providerResponses,
    providerFailures: aggregate.providerFailures,
    providerRateLimits: aggregate.providerRateLimits,
    providerTimeouts: aggregate.providerTimeouts,
    structuredValidationSucceeded: aggregate.structuredValidationSucceeded,
    structuredValidationFailed: aggregate.structuredValidationFailed,
    failuresByStage: { ...aggregate.failuresByStage },
    generationLatency: getTiming(aggregate.generationLatency),
    providerLatency: getTiming(aggregate.providerLatency),
    tokenUsage: {
      input: { ...aggregate.tokenUsage.input },
      output: { ...aggregate.tokenUsage.output },
      total: { ...aggregate.tokenUsage.total },
      responsesWithIncompleteUsage: aggregate.responsesWithIncompleteUsage,
    },
  };
}

// Fixed operation/stage buckets. No prompts, generated text, user IDs,
// session IDs, model-name labels or per-request samples are retained.
export class LLMMetricsCollector {
  private readonly total = createAggregate();
  private readonly operations: Record<LLMOperation, Aggregate> = {
    question_generation: createAggregate(),
    adaptive_question_generation: createAggregate(),
    answer_evaluation: createAggregate(),
    report_generation: createAggregate(),
    other: createAggregate(),
  };

  private readonly now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  beginGeneration(operation: LLMOperation, mode: LLMGenerationMode): GenerationTracker {
    const aggregates = [this.total, this.operations[operation]];
    const startedAt = this.now();
    let completed = false;
    let reserved = false;
    let providerStartedAt: number | null = null;
    let providerFinished = false;

    for (const aggregate of aggregates) {
      aggregate.generationAttempts += 1;

      if (mode === 'text') {
        aggregate.textAttempts += 1;
      } else {
        aggregate.structuredAttempts += 1;
      }
    }

    const finish = (stage?: LLMGenerationStage, errorCode?: string): void => {
      if (completed) {
        return;
      }

      completed = true;
      const finishedAt = this.now();

      for (const aggregate of aggregates) {
        addTiming(aggregate.generationLatency, finishedAt - startedAt);

        if (providerStartedAt !== null && !providerFinished) {
          aggregate.providerFailures += 1;
          addTiming(aggregate.providerLatency, finishedAt - providerStartedAt);
        }

        if (stage === undefined) {
          aggregate.generationSucceeded += 1;
          continue;
        }

        aggregate.generationFailed += 1;
        aggregate.failuresByStage[stage] += 1;

        if (errorCode === 'GEMINI_LOCAL_QUOTA_EXCEEDED') {
          aggregate.localQuotaRejections += 1;
        }

        if (errorCode === 'GEMINI_QUOTA_SERVICE_UNAVAILABLE') {
          aggregate.quotaServiceFailures += 1;
        }

        if (stage === 'provider_request' && errorCode === 'GEMINI_QUOTA_EXCEEDED') {
          aggregate.providerRateLimits += 1;
        }

        if (stage === 'provider_request' && errorCode === 'GEMINI_TIMEOUT') {
          aggregate.providerTimeouts += 1;
        }
      }
    };

    return {
      quotaReserved: (estimatedTokens): void => {
        if (completed || reserved) {
          return;
        }

        reserved = true;

        for (const aggregate of aggregates) {
          aggregate.quotaReservations += 1;

          if (Number.isSafeInteger(estimatedTokens) && estimatedTokens > 0) {
            aggregate.reservedEstimatedInputTokens += estimatedTokens;
          }
        }
      },
      providerStarted: (): void => {
        if (completed || providerStartedAt !== null) {
          return;
        }

        providerStartedAt = this.now();

        for (const aggregate of aggregates) {
          aggregate.providerRequests += 1;
        }
      },
      providerResponded: (usage): void => {
        if (completed || providerStartedAt === null || providerFinished) {
          return;
        }

        providerFinished = true;

        const durationMs = this.now() - providerStartedAt;

        for (const aggregate of aggregates) {
          aggregate.providerResponses += 1;
          addTiming(aggregate.providerLatency, durationMs);
          // Meter received responses even when validation later rejects them.
          recordUsage(aggregate, usage);
        }
      },
      succeed: (): void => {
        finish();
      },
      fail: (stage, errorCode): void => {
        finish(stage, errorCode);
      },
    };
  }

  recordStructuredValidation(operation: LLMOperation, succeeded: boolean): void {
    for (const aggregate of [this.total, this.operations[operation]]) {
      if (succeeded) {
        aggregate.structuredValidationSucceeded += 1;
      } else {
        aggregate.structuredValidationFailed += 1;
      }
    }
  }

  snapshot(): LLMMetricsSnapshot {
    return {
      scope: 'process',
      total: snapshotAggregate(this.total),
      operations: {
        question_generation: snapshotAggregate(this.operations.question_generation),
        adaptive_question_generation: snapshotAggregate(
          this.operations.adaptive_question_generation,
        ),
        answer_evaluation: snapshotAggregate(this.operations.answer_evaluation),
        report_generation: snapshotAggregate(this.operations.report_generation),
        other: snapshotAggregate(this.operations.other),
      },
    };
  }
}

export const llmMetrics = new LLMMetricsCollector();

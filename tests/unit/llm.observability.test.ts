import { describe, expect, it } from 'vitest';

import {
  getLLMOperation,
  LLMMetricsCollector,
  withLLMOperation,
} from '../../src/integrations/llm/llm.observability.js';

const usage = { inputTokens: 120, outputTokens: 30, totalTokens: 150 };

describe('LLM operation context', () => {
  it('uses a fixed fallback outside interview operations', () => {
    expect(getLLMOperation()).toBe('other');
  });

  it('isolates concurrent asynchronous operations', async () => {
    const results = await Promise.all([
      withLLMOperation('question_generation', async () => {
        await Promise.resolve();
        return getLLMOperation();
      }),
      withLLMOperation('adaptive_question_generation', async () => {
        await Promise.resolve();
        return getLLMOperation();
      }),
      withLLMOperation('answer_evaluation', async () => {
        await Promise.resolve();
        return getLLMOperation();
      }),
      withLLMOperation('report_generation', async () => {
        await Promise.resolve();
        return getLLMOperation();
      }),
    ]);

    expect(results).toEqual([
      'question_generation',
      'adaptive_question_generation',
      'answer_evaluation',
      'report_generation',
    ]);
    expect(getLLMOperation()).toBe('other');
  });

  it('restores the outer context after a nested operation', () => {
    withLLMOperation('question_generation', () => {
      expect(withLLMOperation('report_generation', getLLMOperation)).toBe('report_generation');
      expect(getLLMOperation()).toBe('question_generation');
    });

    expect(getLLMOperation()).toBe('other');
  });
});

describe('LLM metrics collector', () => {
  it('starts with bounded empty operation buckets and no latency observations', () => {
    const snapshot = new LLMMetricsCollector().snapshot();

    expect(snapshot.scope).toBe('process');
    expect(Object.keys(snapshot.operations)).toEqual([
      'question_generation',
      'adaptive_question_generation',
      'answer_evaluation',
      'report_generation',
      'other',
    ]);
    expect(snapshot.total.generationAttempts).toBe(0);
    expect(snapshot.total.generationLatency).toEqual({
      observations: 0,
      averageMs: null,
      maxMs: null,
    });
  });

  it('records generation latency, provider latency and returned usage independently', () => {
    let now = 0;
    const collector = new LLMMetricsCollector(() => now);
    const tracker = collector.beginGeneration('question_generation', 'structured');

    expect(collector.snapshot().total.activeGenerations).toBe(1);

    now = 10;
    tracker.quotaReserved(400);
    tracker.providerStarted();
    now = 70;
    tracker.providerResponded(usage);
    now = 80;
    tracker.succeed();

    const snapshot = collector.snapshot();

    expect(snapshot.total).toMatchObject({
      generationAttempts: 1,
      generationSucceeded: 1,
      generationFailed: 0,
      activeGenerations: 0,
      structuredAttempts: 1,
      quotaReservations: 1,
      reservedEstimatedInputTokens: 400,
      providerRequests: 1,
      providerResponses: 1,
      providerFailures: 0,
      generationLatency: { observations: 1, averageMs: 80, maxMs: 80 },
      providerLatency: { observations: 1, averageMs: 60, maxMs: 60 },
      tokenUsage: {
        input: { tokens: 120, observations: 1 },
        output: { tokens: 30, observations: 1 },
        total: { tokens: 150, observations: 1 },
        responsesWithIncompleteUsage: 0,
      },
    });
    expect(snapshot.operations.question_generation).toEqual(snapshot.total);
    expect(snapshot.operations.answer_evaluation.generationAttempts).toBe(0);
  });

  it('counts missing usage separately from explicitly reported zero tokens', () => {
    const collector = new LLMMetricsCollector();

    const tracker = collector.beginGeneration('other', 'text');
    tracker.providerStarted();
    tracker.providerResponded({ inputTokens: null, outputTokens: 0, totalTokens: null });
    tracker.succeed();

    expect(collector.snapshot().total.tokenUsage).toEqual({
      input: { tokens: 0, observations: 0 },
      output: { tokens: 0, observations: 1 },
      total: { tokens: 0, observations: 0 },
      responsesWithIncompleteUsage: 1,
    });
  });

  it('does not record invalid token counts as observations', () => {
    const collector = new LLMMetricsCollector();
    const tracker = collector.beginGeneration('other', 'text');

    tracker.providerStarted();
    tracker.providerResponded({ inputTokens: -10, outputTokens: NaN, totalTokens: 3.5 });
    tracker.succeed();

    expect(collector.snapshot().total.tokenUsage).toEqual({
      input: { tokens: 0, observations: 0 },
      output: { tokens: 0, observations: 0 },
      total: { tokens: 0, observations: 0 },
      responsesWithIncompleteUsage: 1,
    });
  });

  it('distinguishes quota rejection from a provider request failure', () => {
    const collector = new LLMMetricsCollector();
    const tracker = collector.beginGeneration('report_generation', 'structured');
    tracker.fail('quota_reservation', 'GEMINI_LOCAL_QUOTA_EXCEEDED');

    expect(collector.snapshot().total).toMatchObject({
      generationFailed: 1,
      localQuotaRejections: 1,
      quotaReservations: 0,
      providerRequests: 0,
      providerFailures: 0,
      providerRateLimits: 0,
      failuresByStage: { quota_reservation: 1 },
    });
  });

  it('counts quota service failure separately', () => {
    const collector = new LLMMetricsCollector();
    collector
      .beginGeneration('other', 'text')
      .fail('quota_reservation', 'GEMINI_QUOTA_SERVICE_UNAVAILABLE');

    expect(collector.snapshot().total).toMatchObject({
      quotaServiceFailures: 1,
      localQuotaRejections: 0,
      providerRequests: 0,
    });
  });

  it.each(['GEMINI_QUOTA_EXCEEDED', 'GEMINI_TIMEOUT'])(
    'records upstream error %s without inventing token usage',
    (code) => {
      const collector = new LLMMetricsCollector();
      const tracker = collector.beginGeneration('answer_evaluation', 'structured');
      tracker.quotaReserved(300);
      tracker.providerStarted();
      tracker.fail('provider_request', code);

      expect(collector.snapshot().total).toMatchObject({
        generationFailed: 1,
        providerRequests: 1,
        providerResponses: 0,
        providerFailures: 1,
        providerRateLimits: code === 'GEMINI_QUOTA_EXCEEDED' ? 1 : 0,
        providerTimeouts: code === 'GEMINI_TIMEOUT' ? 1 : 0,
        providerLatency: { observations: 1 },
        tokenUsage: { total: { tokens: 0, observations: 0 } },
      });
    },
  );

  it('retains usage when a received response fails validation', () => {
    const collector = new LLMMetricsCollector();
    const tracker = collector.beginGeneration('report_generation', 'structured');
    tracker.providerStarted();
    tracker.providerResponded(usage);
    tracker.fail('response_validation', 'GEMINI_INCOMPLETE_RESPONSE');

    expect(collector.snapshot().total).toMatchObject({
      generationFailed: 1,
      providerResponses: 1,
      providerFailures: 0,
      failuresByStage: { response_validation: 1 },
      tokenUsage: { total: { tokens: 150, observations: 1 } },
    });
  });

  it('records structured validation independently of provider completion', () => {
    const collector = new LLMMetricsCollector();

    collector.recordStructuredValidation('question_generation', true);
    collector.recordStructuredValidation('report_generation', false);

    const snapshot = collector.snapshot();

    expect(snapshot.total.structuredValidationSucceeded).toBe(1);
    expect(snapshot.total.structuredValidationFailed).toBe(1);
    expect(snapshot.operations.question_generation.structuredValidationSucceeded).toBe(1);
    expect(snapshot.operations.report_generation.structuredValidationFailed).toBe(1);
  });

  it('ignores repeated tracker events and completion', () => {
    const collector = new LLMMetricsCollector();
    const tracker = collector.beginGeneration('other', 'text');

    tracker.quotaReserved(400);
    tracker.quotaReserved(400);
    tracker.providerStarted();
    tracker.providerStarted();
    tracker.providerResponded(usage);
    tracker.providerResponded(usage);
    tracker.succeed();
    tracker.fail('provider_request', 'GEMINI_TIMEOUT');

    expect(collector.snapshot().total).toMatchObject({
      generationAttempts: 1,
      generationSucceeded: 1,
      generationFailed: 0,
      quotaReservations: 1,
      providerRequests: 1,
      providerResponses: 1,
      tokenUsage: { total: { tokens: 150, observations: 1 } },
    });
  });

  it('tracks active concurrent generations and does not share snapshot mutations', () => {
    const collector = new LLMMetricsCollector();
    const first = collector.beginGeneration('question_generation', 'structured');
    const second = collector.beginGeneration('report_generation', 'structured');

    first.succeed();
    const snapshot = collector.snapshot();
    expect(snapshot.total.activeGenerations).toBe(1);
    expect(snapshot.operations.report_generation.activeGenerations).toBe(1);
    snapshot.total.failuresByStage.provider_request = 99;
    snapshot.total.tokenUsage.total.tokens = 99;

    second.fail('client_initialization', 'GEMINI_AUTH_ERROR');

    expect(collector.snapshot().total).toMatchObject({
      activeGenerations: 0,
      generationSucceeded: 1,
      generationFailed: 1,
      failuresByStage: { provider_request: 0, client_initialization: 1 },
      tokenUsage: { total: { tokens: 0 } },
    });
  });
});

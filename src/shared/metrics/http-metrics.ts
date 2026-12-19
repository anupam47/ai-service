export const HTTP_LATENCY_BUCKETS_MS = [
  5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000, 60000, 120000,
] as const;

export const MAX_HTTP_ENDPOINT_SERIES = 64;

const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

export type RequestOutcome = 'success' | 'client_error' | 'server_error' | 'aborted';

interface RequestObservation {
  route: string;
  statusCode: number | null;
  durationMs: number;
  aborted: boolean;
}

interface OutcomeCounts {
  success: number;
  client_error: number;
  server_error: number;
  aborted: number;
}

interface Aggregate {
  count: number;
  outcomes: OutcomeCounts;
  totalDurationMs: number;
  maxDurationMs: number;
  buckets: number[];
}

interface EndpointAggregate {
  method: string;
  route: string;
  aggregate: Aggregate;
}

export interface LatencySnapshot {
  observations: number;
  averageMs: number | null;
  maxMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
}

export interface HttpMetricsSnapshot {
  scope: 'process';
  uptimeSeconds: number;
  startedRequests: number;
  finishedRequests: number;
  activeRequests: number;
  outcomes: OutcomeCounts;
  statusCodes: Record<string, number>;
  latency: LatencySnapshot;
  latencyBuckets: { upperBoundMs: number | null; count: number }[];
  endpoints: {
    method: string;
    route: string;
    finishedRequests: number;
    outcomes: OutcomeCounts;
    latency: LatencySnapshot;
  }[];
  overflowEndpointRequests: number;
}

function createAggregate(): Aggregate {
  return {
    count: 0,
    outcomes: { success: 0, client_error: 0, server_error: 0, aborted: 0 },
    totalDurationMs: 0,
    maxDurationMs: 0,
    buckets: Array.from({ length: HTTP_LATENCY_BUCKETS_MS.length + 1 }, () => 0),
  };
}

function normalizeStatusCode(statusCode: number | null): number | null {
  return statusCode !== null &&
    Number.isInteger(statusCode) &&
    statusCode >= 100 &&
    statusCode <= 599
    ? statusCode
    : null;
}

export function getRequestOutcome(statusCode: number | null, aborted: boolean): RequestOutcome {
  if (aborted) {
    return 'aborted';
  }

  if (statusCode === null || statusCode >= 500) {
    return 'server_error';
  }

  if (statusCode >= 400) {
    return 'client_error';
  }

  return 'success';
}

function normalizeRoute(route: string): string {
  // The caller must supply a registered route template, not a request URL.
  // Reject unsuitable labels as a second layer of protection.
  if (route === 'unresolved') {
    return route;
  }

  return route.length <= 160 && /^\/[a-zA-Z0-9_/:.-]*$/u.test(route) ? route : 'unresolved';
}

function addObservation(aggregate: Aggregate, outcome: RequestOutcome, durationMs: number): void {
  aggregate.count += 1;
  aggregate.outcomes[outcome] += 1;
  aggregate.totalDurationMs += durationMs;
  aggregate.maxDurationMs = Math.max(aggregate.maxDurationMs, durationMs);

  const matchingBucket = HTTP_LATENCY_BUCKETS_MS.findIndex(
    (upperBound) => durationMs <= upperBound,
  );
  const bucketIndex = matchingBucket === -1 ? HTTP_LATENCY_BUCKETS_MS.length : matchingBucket;

  aggregate.buckets[bucketIndex] = (aggregate.buckets[bucketIndex] ?? 0) + 1;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function estimatePercentile(aggregate: Aggregate, percentile: number): number | null {
  if (aggregate.count === 0) {
    return null;
  }

  const rank = Math.ceil((percentile / 100) * aggregate.count);
  let cumulative = 0;

  for (const [index, count] of aggregate.buckets.entries()) {
    cumulative += count;

    if (cumulative >= rank) {
      const upperBound = HTTP_LATENCY_BUCKETS_MS[index] ?? aggregate.maxDurationMs;

      // Report a conservative bucket-based upper-bound estimate, capped
      // at the observed maximum. The overflow bucket uses that maximum.
      return round(Math.min(upperBound, aggregate.maxDurationMs));
    }
  }

  return round(aggregate.maxDurationMs);
}

function getLatency(aggregate: Aggregate): LatencySnapshot {
  return {
    observations: aggregate.count,
    averageMs: aggregate.count === 0 ? null : round(aggregate.totalDurationMs / aggregate.count),
    maxMs: aggregate.count === 0 ? null : round(aggregate.maxDurationMs),
    p50Ms: estimatePercentile(aggregate, 50),
    p95Ms: estimatePercentile(aggregate, 95),
    p99Ms: estimatePercentile(aggregate, 99),
  };
}

export class HttpMetricsCollector {
  private startedRequests = 0;
  private readonly total = createAggregate();
  private readonly statusCodes = new Map<number, number>();
  private readonly endpoints = new Map<string, EndpointAggregate>();
  private readonly overflow = createAggregate();
  private readonly maxEndpointSeries: number;

  constructor(maxEndpointSeries = MAX_HTTP_ENDPOINT_SERIES) {
    if (
      !Number.isSafeInteger(maxEndpointSeries) ||
      maxEndpointSeries < 1 ||
      maxEndpointSeries > MAX_HTTP_ENDPOINT_SERIES
    ) {
      throw new RangeError('Invalid HTTP metrics endpoint series limit');
    }

    this.maxEndpointSeries = maxEndpointSeries;
  }

  beginRequest(method: string): (observation: RequestObservation) => void {
    this.startedRequests += 1;

    const safeMethod = allowedMethods.has(method) ? method : 'OTHER';
    let finished = false;

    return (observation): void => {
      // Finish and close events can both be emitted for one response.
      if (finished) {
        return;
      }

      finished = true;

      const durationMs =
        Number.isFinite(observation.durationMs) && observation.durationMs >= 0
          ? observation.durationMs
          : 0;
      const statusCode = normalizeStatusCode(observation.statusCode);
      const outcome = getRequestOutcome(statusCode, observation.aborted);

      addObservation(this.total, outcome, durationMs);

      // Aborted requests are not successfully delivered HTTP responses,
      // even if headers had already been written before disconnection.
      if (!observation.aborted && statusCode !== null) {
        this.statusCodes.set(statusCode, (this.statusCodes.get(statusCode) ?? 0) + 1);
      }

      const route = normalizeRoute(observation.route);
      const key = `${safeMethod} ${route}`;
      let endpoint = this.endpoints.get(key);

      if (!endpoint) {
        if (this.endpoints.size >= this.maxEndpointSeries) {
          addObservation(this.overflow, outcome, durationMs);
          return;
        }

        endpoint = { method: safeMethod, route, aggregate: createAggregate() };
        this.endpoints.set(key, endpoint);
      }

      addObservation(endpoint.aggregate, outcome, durationMs);
    };
  }

  snapshot(): HttpMetricsSnapshot {
    const total = this.total;

    const endpoints = Array.from(this.endpoints.values(), ({ method, route, aggregate }) => ({
      method,
      route,
      finishedRequests: aggregate.count,
      outcomes: { ...aggregate.outcomes },
      latency: getLatency(aggregate),
    })).sort(
      (left, right) =>
        right.finishedRequests - left.finishedRequests ||
        left.route.localeCompare(right.route) ||
        left.method.localeCompare(right.method),
    );

    return {
      scope: 'process',
      uptimeSeconds: round(process.uptime()),
      startedRequests: this.startedRequests,
      finishedRequests: total.count,
      activeRequests: this.startedRequests - total.count,
      outcomes: { ...total.outcomes },
      statusCodes: Object.fromEntries(
        Array.from(this.statusCodes.entries()).sort(([left], [right]) => left - right),
      ),
      latency: getLatency(total),
      latencyBuckets: total.buckets.map((count, index) => ({
        upperBoundMs: HTTP_LATENCY_BUCKETS_MS[index] ?? null,
        count,
      })),
      endpoints,
      overflowEndpointRequests: this.overflow.count,
    };
  }
}

export const httpMetrics = new HttpMetricsCollector();

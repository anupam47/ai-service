import { performance } from 'node:perf_hooks';

export type DependencyOutcome =
  'reachable' | 'rate_limited' | 'timeout' | 'unavailable' | 'invalid_response';

export type DependencyStatus = 'unknown' | 'healthy' | 'degraded' | 'unavailable';

export type DependencyObserver = (outcome: DependencyOutcome) => void;

interface Observation {
  outcome: DependencyOutcome;
  observedAt: string;
  durationMs: number;
}

export interface DependencyHealthSnapshot {
  status: DependencyStatus;
  stale: boolean;
  freshnessMs: number;
  attempts: number;
  completed: number;
  active: number;
  outcomes: Record<DependencyOutcome, number>;
  lastObservation: Observation | null;
  observationAgeMs: number | null;
}

const FRESHNESS_MS = 5 * 60 * 1000;

function outcomeStatus(outcome: DependencyOutcome): DependencyStatus {
  switch (outcome) {
    case 'reachable':
      return 'healthy';
    case 'rate_limited':
      return 'degraded';
    case 'timeout':
    case 'unavailable':
    case 'invalid_response':
      return 'unavailable';
  }
}

// Passive, process-local observations only. No credentials, identity, URLs,
// response bodies, raw errors or unbounded labels are retained.
export class DependencyHealth {
  private attempts = 0;
  private completed = 0;
  private latestSequence = 0;
  private observedAtMonotonic: number | null = null;
  private observation: Observation | null = null;
  private readonly outcomes: Record<DependencyOutcome, number> = {
    reachable: 0,
    rate_limited: 0,
    timeout: 0,
    unavailable: 0,
    invalid_response: 0,
  };

  private readonly now: () => number;
  private readonly wallNow: () => number;

  constructor(
    now: () => number = () => performance.now(),
    wallNow: () => number = () => Date.now(),
  ) {
    this.now = now;
    this.wallNow = wallNow;
  }

  begin(): DependencyObserver {
    this.attempts += 1;
    const sequence = this.attempts;
    const startedAt = this.now();
    let completed = false;

    return (outcome): void => {
      if (completed) {
        return;
      }

      completed = true;
      this.completed += 1;
      this.outcomes[outcome] += 1;

      // A late result from an older request must not replace a newer observation.
      if (sequence <= this.latestSequence) {
        return;
      }

      const observedAt = this.now();
      this.latestSequence = sequence;
      this.observedAtMonotonic = observedAt;
      this.observation = {
        outcome,
        observedAt: new Date(this.wallNow()).toISOString(),
        durationMs: Math.round(Math.max(0, observedAt - startedAt) * 100) / 100,
      };
    };
  }

  invalidate(): void {
    this.latestSequence = this.attempts;
    this.observation = null;
    this.observedAtMonotonic = null;
  }

  snapshot(): DependencyHealthSnapshot {
    const ageMs =
      this.observedAtMonotonic === null
        ? null
        : Math.max(0, Math.round(this.now() - this.observedAtMonotonic));

    const stale = ageMs !== null && ageMs >= FRESHNESS_MS;

    return {
      status: this.observation && !stale ? outcomeStatus(this.observation.outcome) : 'unknown',
      stale,
      freshnessMs: FRESHNESS_MS,
      attempts: this.attempts,
      completed: this.completed,
      active: this.attempts - this.completed,
      outcomes: { ...this.outcomes },
      lastObservation: this.observation ? { ...this.observation } : null,
      observationAgeMs: ageMs,
    };
  }
}

export const mongoHealth = new DependencyHealth();
export const taansHealth = new DependencyHealth();
export const geminiHealth = new DependencyHealth();

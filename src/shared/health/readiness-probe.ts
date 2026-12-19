import type { DependencyHealth, DependencyOutcome } from './dependency-health.js';

interface ProbeFlight {
  result: Promise<boolean>;
  invalidate(): void;
}

function waitWithinDeadline(result: Promise<boolean>, timeoutMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timeout = setTimeout(() => {
      resolve(false);
    }, timeoutMs);

    void result.then((ready) => {
      clearTimeout(timeout);
      resolve(ready);
    });
  });
}

// A timed-out driver operation may still be running. Keep the flight registered
// until it actually settles, preventing repeated readiness calls from starting
// an unbounded number of pings. A connection lifecycle change invalidates it.
export class ReadinessProbe {
  private flight: ProbeFlight | null = null;

  private readonly health: DependencyHealth;

  constructor(health: DependencyHealth) {
    this.health = health;
  }

  isInFlight(): boolean {
    return this.flight !== null;
  }

  check(ping: () => Promise<unknown>, timeoutMs: number): Promise<boolean> {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
      return Promise.resolve(false);
    }

    if (this.flight) {
      return waitWithinDeadline(this.flight.result, timeoutMs);
    }

    const observe = this.health.begin();
    let completed = false;
    let resolveResult: ((result: boolean) => void) | undefined;

    const result = new Promise<boolean>((resolve) => {
      resolveResult = resolve;
    });

    const complete = (outcome: DependencyOutcome): void => {
      if (completed) {
        return;
      }

      completed = true;
      clearTimeout(timeout);

      observe(outcome);
      resolveResult?.(outcome === 'reachable');
    };

    const flight: ProbeFlight = {
      result,
      invalidate: (): void => {
        complete('unavailable');
      },
    };

    this.flight = flight;

    const timeout = setTimeout(() => {
      complete('timeout');
    }, timeoutMs);

    void (async () => {
      try {
        await ping();
        complete('reachable');
      } catch {
        complete('unavailable');
      } finally {
        if (this.flight === flight) {
          this.flight = null;
        }
      }
    })();

    return result;
  }

  invalidate(): void {
    const flight = this.flight;
    this.flight = null;
    flight?.invalidate();
    this.health.invalidate();
  }
}

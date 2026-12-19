// Bound outstanding upstream calls per process without retaining credentials,
// allocating a waiting queue or relying on client-supplied proxy headers.
export class AuthAdmission {
  private active = 0;
  private rejected = 0;
  private readonly limit: number;

  constructor(limit: number) {
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new RangeError('Invalid authentication concurrency limit');
    }

    this.limit = limit;
  }

  tryAcquire(): (() => void) | null {
    if (this.active >= this.limit) {
      this.rejected += 1;
      return null;
    }

    this.active += 1;
    let released = false;

    return (): void => {
      if (released) {
        return;
      }

      released = true;
      this.active -= 1;
    };
  }

  snapshot(): { limit: number; active: number; rejected: number } {
    return {
      limit: this.limit,
      active: this.active,
      rejected: this.rejected,
    };
  }
}

// Initial single-process safety ceiling; tune using measured upstream latency
// and resource usage. Taans remains responsible for identity/rate validation.
export const authAdmission = new AuthAdmission(32);

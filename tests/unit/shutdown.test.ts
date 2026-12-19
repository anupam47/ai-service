import { afterEach, describe, expect, it, vi } from 'vitest';

import { drainServerAndCloseDatabase } from '../../src/shared/shutdown.js';
import type { DrainableServer } from '../../src/shared/shutdown.js';

afterEach(() => {
  vi.useRealTimers();
});

function callbacks() {
  return {
    onError: vi.fn(),
    onForcedConnectionsClose: vi.fn(),
  };
}

describe('Graceful shutdown', () => {
  it('closes HTTP before closing the database', async () => {
    const events: string[] = [];
    const forceClose = vi.fn();
    const server: DrainableServer = {
      listening: true,
      close: (complete): void => {
        events.push('http');
        complete();
      },
      closeAllConnections: forceClose,
    };
    const closeDatabase = (): Promise<void> => {
      events.push('database');
      return Promise.resolve();
    };

    await expect(drainServerAndCloseDatabase(server, closeDatabase, callbacks())).resolves.toBe(
      true,
    );
    expect(events).toEqual(['http', 'database']);
    expect(forceClose).not.toHaveBeenCalled();
  });

  it('closes the database even if the server has not started listening', async () => {
    const close = vi.fn();
    const server: DrainableServer = {
      listening: false,
      close,
      closeAllConnections: vi.fn(),
    };
    const closeDatabase = vi.fn(() => Promise.resolve());

    await expect(drainServerAndCloseDatabase(server, closeDatabase, callbacks())).resolves.toBe(
      true,
    );
    expect(close).not.toHaveBeenCalled();
    expect(closeDatabase).toHaveBeenCalledTimes(1);
  });

  it('reports a database shutdown failure instead of success', async () => {
    const error = new Error('database close failed');
    const handlers = callbacks();

    await expect(
      drainServerAndCloseDatabase(null, () => Promise.reject(error), handlers),
    ).resolves.toBe(false);

    expect(handlers.onError).toHaveBeenCalledExactlyOnceWith('database', error);
  });

  it('attempts database cleanup after an HTTP close error', async () => {
    const error = new Error('HTTP close failed');
    const handlers = callbacks();
    const server: DrainableServer = {
      listening: true,
      close: (complete): void => {
        complete(error);
      },
      closeAllConnections: vi.fn(),
    };
    const closeDatabase = vi.fn(() => Promise.resolve());

    await expect(drainServerAndCloseDatabase(server, closeDatabase, handlers)).resolves.toBe(false);
    expect(handlers.onError).toHaveBeenCalledExactlyOnceWith('http', error);
    expect(closeDatabase).toHaveBeenCalledTimes(1);
  });

  it('marks a forced HTTP drain as unclean and then closes the database', async () => {
    vi.useFakeTimers();
    const handlers = callbacks();
    let complete: ((error?: Error) => void) | undefined;

    const forceClose = vi.fn(() => {
      complete?.();
    });
    const server: DrainableServer = {
      listening: true,
      close: (callback): void => {
        complete = callback;
      },
      closeAllConnections: forceClose,
    };
    const closeDatabase = vi.fn(() => Promise.resolve());

    const result = drainServerAndCloseDatabase(server, closeDatabase, handlers, 100);
    expect(closeDatabase).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);
    await expect(result).resolves.toBe(false);
    expect(handlers.onForcedConnectionsClose).toHaveBeenCalledTimes(1);
    expect(forceClose).toHaveBeenCalledTimes(1);
    expect(closeDatabase).toHaveBeenCalledTimes(1);
  });
});
